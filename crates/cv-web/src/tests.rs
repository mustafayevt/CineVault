//! HTTP-level tests of the sign-in rules and of the server inside the desktop app.
//!
//! The router tests set the peer address by hand (the `ConnectInfo` a real connection would
//! carry), so a public, a private and a proxied client can be checked without a network. The
//! embed tests start the real server on a free port and talk to it over TCP.

use std::net::{IpAddr, SocketAddr};
use std::path::Path;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{Request, StatusCode, header};
use cv_app::data_location::{DataLocation, LocationInputs};
use cv_app::secrets::SecretStore;
use cv_app::services::{AppServices, BootOptions};
use cv_ipc::image::ImageContext;
use ipnet::IpNet;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tower::ServiceExt;

use crate::auth::{self, Auth, HostMode};
use crate::embed::{self, BrowserAccessConfig, EmbedOptions, Shared, StartError};
use crate::server;
use crate::state::{Borrowed, Commands, DeleteGuard, Streams, UiAssets, UiFile, WebState};

const PASSWORD: &str = "a long enough password";
const INDEX: &str =
    "<!doctype html><html><head><title>CineVault</title></head><body>app</body></html>";

fn boot(root: &Path) -> Arc<AppServices> {
    let inputs = LocationInputs {
        exe_dir: root.join("app"),
        user_data_base: root.join("data"),
        user_config_base: root.join("config"),
    };
    std::fs::create_dir_all(&inputs.exe_dir).unwrap();
    let location = DataLocation::resolve(&inputs);
    let options =
        BootOptions::new(location, Arc::new(SecretStore::in_memory())).without_providers();
    AppServices::boot(options).expect("the services boot")
}

fn ui() -> UiAssets {
    UiAssets::Embedded(Arc::new(|path: &str| {
        (path == "index.html").then(|| UiFile {
            bytes: INDEX.as_bytes().to_vec(),
            mime: "text/html".to_owned(),
        })
    }))
}

fn web_state(
    services: &Arc<AppServices>,
    host: HostMode,
    lan_only: bool,
    trust_proxy: Vec<IpNet>,
) -> WebState {
    let data_root = services.location().root().to_path_buf();
    let images = Arc::new(ImageContext::from_services(services));
    WebState {
        services: Arc::clone(services),
        commands: Arc::new(Commands::build(services, &images, Borrowed::default())),
        images,
        auth: Arc::new(Auth::open_as(&data_root, host).unwrap()),
        progress: Arc::new(cv_ipc::jobs::ProgressHub::default()),
        notices: cv_ipc::notices::NoticeHub::from_app(Arc::clone(services.notices())),
        streams: Arc::new(Streams::default()),
        delete_guard: Arc::new(DeleteGuard::default()),
        data_root,
        bind: "0.0.0.0".to_owned(),
        port: 8787,
        keys_locked: false,
        trust_proxy,
        ui: ui(),
        lan_only,
        proxy_warned: Arc::default(),
    }
}

struct Answer {
    status: StatusCode,
    headers: axum::http::HeaderMap,
    cookies: Vec<String>,
    body: String,
}

impl Answer {
    fn session(&self) -> Option<String> {
        self.cookies
            .iter()
            .find_map(|cookie| cookie.strip_prefix("cv_session="))
            .and_then(|rest| rest.split(';').next())
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
    }
}

async fn call(
    state: &WebState,
    method: &str,
    uri: &str,
    peer: &str,
    headers: &[(&str, &str)],
    body: Option<serde_json::Value>,
) -> Answer {
    let peer: IpAddr = peer.parse().unwrap();
    let mut request = Request::builder().method(method).uri(uri);
    request = request.header(header::HOST, "cinevault.test:8787");
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    let body = match body {
        Some(json) => {
            request = request.header(header::CONTENT_TYPE, "application/json");
            Body::from(json.to_string())
        }
        None => Body::empty(),
    };
    let mut request = request.body(body).unwrap();
    request
        .extensions_mut()
        .insert(ConnectInfo(SocketAddr::new(peer, 50_000)));
    let response = server::router(state.clone())
        .oneshot(request)
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let cookies = response
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok().map(str::to_owned))
        .collect();
    let bytes = axum::body::to_bytes(response.into_body(), 4 * 1024 * 1024)
        .await
        .unwrap();
    Answer {
        status,
        headers,
        cookies,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    }
}

fn set_password(state: &WebState) {
    state.auth.set_password_unattended(PASSWORD).unwrap();
}

fn pin_of(state: &WebState) -> String {
    let text = std::fs::read_to_string(state.data_root.join(auth::PIN_FILE)).unwrap();
    text.split("PIN: ")
        .nth(1)
        .unwrap()
        .chars()
        .take(8)
        .collect()
}

/// Signs in from the home network; returns the cookie header and the page's CSRF token.
async fn signed_in(state: &WebState) -> (String, String) {
    let answer = call(
        state,
        "POST",
        "/api/login",
        "192.168.1.30",
        &[],
        Some(serde_json::json!({ "password": PASSWORD })),
    )
    .await;
    let cookie = format!("cv_session={}", answer.session().expect("a session cookie"));
    let page = call(
        state,
        "GET",
        "/",
        "192.168.1.30",
        &[("cookie", &cookie)],
        None,
    )
    .await;
    let csrf = page
        .body
        .split("__CINEVAULT_CSRF__=\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .expect("the page carries the token")
        .to_owned();
    (cookie, csrf)
}

/// One command from a signed-in browser; the answer's `{ok, data | error}`.
async fn invoke(
    state: &WebState,
    (cookie, csrf): &(String, String),
    cmd: &str,
    args: serde_json::Value,
) -> serde_json::Value {
    let answer = call(
        state,
        "POST",
        "/api/invoke",
        "192.168.1.30",
        &[("cookie", cookie), ("x-cinevault-csrf", csrf)],
        Some(serde_json::json!({ "cmd": cmd, "args": args, "client": "t" })),
    )
    .await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.body);
    serde_json::from_str(&answer.body).unwrap()
}

async fn set_from_browser(
    state: &WebState,
    session: &(String, String),
    key: &str,
    value: &serde_json::Value,
) -> serde_json::Value {
    let args = serde_json::json!({ "key": key, "valueJson": value.to_string() });
    invoke(state, session, "set_setting", args).await
}

const HOST_SETTING: &str = "This setting is changed on the computer that runs CineVault.";

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_browser_cannot_choose_a_tool_program() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    set_password(&state);
    let session = signed_in(&state).await;
    let answer = invoke(
        &state,
        &session,
        "set_tool_path",
        serde_json::json!({ "tool": "ffmpeg", "path": r"\\files\share\ffmpeg.exe" }),
    )
    .await;
    assert_eq!(answer["ok"], false);
    assert_eq!(answer["error"]["code"], "not_applicable");
    assert_eq!(
        answer["error"]["message"],
        "A tool's path is set on the computer that runs CineVault."
    );
    assert_eq!(services.settings().get("tools.path.ffmpeg"), None);
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_browser_cannot_change_the_host_settings() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    set_password(&state);
    let session = signed_in(&state).await;
    for key in [
        "general.update-channel",
        "general.update-public-key",
        "tools.path.ffmpeg",
        "tools.path.mediainfo",
        "player.kind",
        "player.path",
        "player.custom-command",
    ] {
        let value = serde_json::json!("https://updates.example.net/manifest.json");
        let answer = set_from_browser(&state, &session, key, &value).await;
        assert_eq!(answer["ok"], false, "{key}");
        assert_eq!(answer["error"], HOST_SETTING, "{key}");
        assert_eq!(services.settings().get(key), None, "{key}");
    }

    // Folders the host writes into: inside the roots (the data folder here) or nothing.
    let inside = state.data_root.join("media").join(".trash");
    let outside = dir.path().join("elsewhere");
    std::fs::create_dir_all(&outside).unwrap();
    let walk = format!(
        "{}/../../elsewhere",
        state.data_root.join("media").display()
    );
    for key in ["files.trash-folder", "metadata.nfo-collection-folder"] {
        for refused in [outside.to_str().unwrap(), walk.as_str()] {
            let answer = set_from_browser(&state, &session, key, &serde_json::json!(refused)).await;
            assert_eq!(answer["ok"], false, "{key} {refused}");
            assert_eq!(services.settings().get(key), None, "{key}");
        }
        let value = serde_json::json!(inside.to_str().unwrap());
        let answer = set_from_browser(&state, &session, key, &value).await;
        assert_eq!(answer["ok"], true, "{key}: {answer}");
        assert_eq!(services.settings().get(key), Some(value), "{key}");
        let cleared = set_from_browser(&state, &session, key, &serde_json::json!("")).await;
        assert_eq!(cleared["ok"], true, "{key}: {cleared}");
    }
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_browser_reset_keeps_the_host_settings() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    set_password(&state);
    let channel = serde_json::json!("https://updates.example.net/manifest.json");
    // Set at the computer.
    services
        .settings()
        .set("general.update-channel", channel.clone())
        .unwrap();
    services
        .settings()
        .set("appearance.motion", serde_json::json!("reduce"))
        .unwrap();
    let session = signed_in(&state).await;
    let keys = serde_json::json!(["general.update-channel", "appearance.motion"]);
    let answer = invoke(
        &state,
        &session,
        "reset_settings",
        serde_json::json!({ "keys": keys }),
    )
    .await;
    assert_eq!(answer["ok"], true, "{answer}");
    assert_eq!(services.settings().get("appearance.motion"), None);
    assert_eq!(
        services.settings().get("general.update-channel"),
        Some(channel)
    );
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_welcome_page_is_for_the_home_network_only() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());

    let home = call(&state, "GET", "/setup", "192.168.1.30", &[], None).await;
    assert_eq!(home.status, StatusCode::OK);
    assert!(home.body.contains("Create password"));
    assert!(home.cookies.iter().any(|c| c.starts_with("cv_setup=")));

    let public = call(&state, "GET", "/setup", "8.8.8.8", &[], None).await;
    assert_eq!(public.status, StatusCode::FORBIDDEN);
    assert!(public.body.contains("Finish setup from your home network"));
    assert!(public.cookies.is_empty());

    // A public address cannot set the password even with a claim it guessed.
    let posted = call(
        &state,
        "POST",
        "/api/setup",
        "8.8.8.8",
        &[],
        Some(serde_json::json!({ "password": PASSWORD, "confirm": PASSWORD })),
    )
    .await;
    assert_eq!(posted.status, StatusCode::FORBIDDEN);
    assert!(!state.auth.has_password());
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_forwarded_address_counts_only_from_a_trusted_proxy() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let trusted: Vec<IpNet> = vec!["10.0.0.0/8".parse().unwrap()];
    let state = web_state(&services, HostMode::Server, false, trusted);

    // A public peer that is not a trusted proxy cannot claim a home address.
    let spoofed = call(
        &state,
        "GET",
        "/setup",
        "203.0.113.9",
        &[("x-forwarded-for", "192.168.1.30")],
        None,
    )
    .await;
    assert_eq!(spoofed.status, StatusCode::FORBIDDEN);

    // Through the trusted proxy, the forwarded client decides, both ways.
    let proxied_public = call(
        &state,
        "GET",
        "/setup",
        "10.0.0.2",
        &[("x-forwarded-for", "198.51.100.7")],
        None,
    )
    .await;
    assert_eq!(proxied_public.status, StatusCode::FORBIDDEN);
    let proxied_home = call(
        &state,
        "GET",
        "/setup",
        "10.0.0.2",
        &[("x-forwarded-for", "192.168.1.30")],
        None,
    )
    .await;
    assert_eq!(proxied_home.status, StatusCode::OK);
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_pin_reset_works_from_home_and_ends_the_old_sessions() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    set_password(&state);

    let signed_in = call(
        &state,
        "POST",
        "/api/login",
        "192.168.1.40",
        &[],
        Some(serde_json::json!({ "password": PASSWORD })),
    )
    .await;
    let old = signed_in.session().expect("a session cookie");
    let old_cookie = format!("cv_session={old}");

    let away = call(&state, "POST", "/api/reset/start", "8.8.8.8", &[], None).await;
    assert_eq!(away.status, StatusCode::FORBIDDEN);
    assert!(away.body.contains("home network"));
    assert!(!state.data_root.join(auth::PIN_FILE).exists());

    let started = call(
        &state,
        "POST",
        "/api/reset/start",
        "192.168.1.30",
        &[],
        None,
    )
    .await;
    assert_eq!(started.status, StatusCode::OK, "{}", started.body);
    assert!(started.body.contains(auth::PIN_FILE));
    let pin = pin_of(&state);
    // The answer and nothing the page sees carries the PIN itself.
    assert!(!started.body.contains(&pin));

    let wrong = if pin == "00000000" {
        "00000001"
    } else {
        "00000000"
    };
    let refused = call(
        &state,
        "POST",
        "/api/reset/finish",
        "192.168.1.30",
        &[],
        Some(serde_json::json!({ "pin": wrong, "password": "a new long password", "confirm": "a new long password" })),
    )
    .await;
    assert_eq!(refused.status, StatusCode::UNAUTHORIZED);
    assert!(refused.body.contains("4 tries left"));

    let done = call(
        &state,
        "POST",
        "/api/reset/finish",
        "192.168.1.30",
        &[],
        Some(serde_json::json!({ "pin": pin, "password": "a new long password", "confirm": "a new long password" })),
    )
    .await;
    assert_eq!(done.status, StatusCode::OK, "{}", done.body);
    let new = done.session().expect("signed in after the reset");
    assert!(!state.data_root.join(auth::PIN_FILE).exists());

    let old_info = call(
        &state,
        "GET",
        "/api/server/info",
        "192.168.1.40",
        &[("cookie", &old_cookie)],
        None,
    )
    .await;
    assert_eq!(old_info.status, StatusCode::UNAUTHORIZED);
    let new_cookie = format!("cv_session={new}");
    let new_info = call(
        &state,
        "GET",
        "/api/server/info",
        "192.168.1.30",
        &[("cookie", &new_cookie)],
        None,
    )
    .await;
    assert_eq!(new_info.status, StatusCode::OK);
    assert!(new_info.body.contains("\"host\":\"server\""));
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_desktop_host_has_no_welcome_and_no_pin() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let host = HostMode::Desktop {
        computer: "STUDY-PC".to_owned(),
    };
    let state = web_state(&services, host, true, Vec::new());

    let setup = call(&state, "GET", "/setup", "192.168.1.30", &[], None).await;
    assert_eq!(setup.status, StatusCode::SEE_OTHER);

    let login = call(&state, "GET", "/login", "192.168.1.30", &[], None).await;
    assert_eq!(login.status, StatusCode::OK);
    assert!(
        login
            .body
            .contains("Change it in CineVault's Settings on STUDY-PC.")
    );

    let reset = call(
        &state,
        "POST",
        "/api/reset/start",
        "192.168.1.30",
        &[],
        None,
    )
    .await;
    assert_eq!(reset.status, StatusCode::FORBIDDEN);
    assert!(reset.body.contains("STUDY-PC"));
    assert!(!state.data_root.join(auth::PIN_FILE).exists());
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn home_network_only_refuses_public_peers() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let host = HostMode::Desktop {
        computer: "STUDY-PC".to_owned(),
    };
    let state = web_state(&services, host.clone(), true, Vec::new());
    set_password(&state);

    for uri in ["/login", "/healthz", "/", "/api/stream"] {
        let public = call(&state, "GET", uri, "8.8.8.8", &[], None).await;
        assert_eq!(public.status, StatusCode::FORBIDDEN, "{uri}");
        assert_eq!(public.body, server::HOME_ONLY);
    }
    // Even a forwarded header does not help: the desktop trusts no proxy.
    let forwarded = call(
        &state,
        "GET",
        "/login",
        "8.8.8.8",
        &[("x-forwarded-for", "192.168.1.30")],
        None,
    )
    .await;
    assert_eq!(forwarded.status, StatusCode::FORBIDDEN);
    for peer in [
        "127.0.0.1",
        "192.168.1.30",
        "10.1.2.3",
        "fe80::1",
        "100.64.1.1",
    ] {
        let home = call(&state, "GET", "/login", peer, &[], None).await;
        assert_eq!(home.status, StatusCode::OK, "{peer}");
    }

    // With the option off, a public peer reaches the sign-in page and nothing more.
    let open = web_state(&services, host, false, Vec::new());
    let page = call(&open, "GET", "/login", "8.8.8.8", &[], None).await;
    assert_eq!(page.status, StatusCode::OK);
    let library = call(&open, "GET", "/", "8.8.8.8", &[], None).await;
    assert_eq!(library.status, StatusCode::SEE_OTHER);
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stale_assets_never_receive_the_browser_shell() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let mut state = web_state(&services, HostMode::Server, false, vec![]);
    std::fs::write(dir.path().join("index.html"), INDEX).unwrap();
    for ui in [
        UiAssets::Folder(dir.path().to_owned()),
        ui(),
        UiAssets::Embedded(Arc::new(|_| {
            Some(UiFile {
                bytes: INDEX.as_bytes().to_vec(),
                mime: "text/html; charset=utf-8".to_owned(),
            })
        })),
    ] {
        state.ui = ui;
        for path in ["/assets/old-build.js", "/assets/old-build.css", "/sw.js"] {
            let answer = call(&state, "GET", path, "127.0.0.1", &[], None).await;
            assert_eq!(answer.status, StatusCode::NOT_FOUND, "{path}");
            assert!(!answer.body.contains("__CINEVAULT_TRANSPORT__"));
        }
    }
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn health_requires_the_library_and_the_ui_but_not_provider_keys() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let mut state = web_state(&services, HostMode::Server, false, vec![]);
    state.ui = UiAssets::Folder(dir.path().to_owned());
    state.keys_locked = true;
    let health = |state| call(state, "GET", "/healthz", "127.0.0.1", &[], None);
    let missing = health(&state).await;
    assert_eq!(missing.status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(!missing.body.contains(dir.path().to_str().unwrap()));
    std::fs::write(dir.path().join("index.html"), INDEX).unwrap();
    let ready = health(&state).await;
    assert_eq!(ready.status, StatusCode::OK);
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&ready.body).unwrap(),
        serde_json::json!({"status":"ok", "keys":"locked"})
    );
    services.shutdown();
}

// On Unix a pooled connection can still answer a query after the library path disappears.
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn health_reports_a_library_that_went_away_after_startup() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, vec![]);
    let path = services.db().path();
    let moved = path.with_extension("moved");
    std::fs::rename(path, &moved).unwrap();
    let answer = call(&state, "GET", "/healthz", "127.0.0.1", &[], None).await;
    std::fs::rename(&moved, path).unwrap();
    assert_eq!(answer.status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(answer.body.contains("Library unreadable"));
    assert!(!answer.body.contains(dir.path().to_str().unwrap()));
    services.shutdown();
}

#[tokio::test]
async fn the_opening_library_answers_health_checks_before_it_is_ready() {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let port = listener.local_addr().unwrap().port();
    // Bound the blocking worker too, so a failed probe cannot hang runtime shutdown.
    let (release, hold) = std::sync::mpsc::channel();
    let opening = crate::headless::while_opening(listener, move || {
        hold.recv_timeout(std::time::Duration::from_secs(10))
            .map_err(std::io::Error::other)
    });
    let probe = async move {
        let answer = http(port, "GET", "/healthz", None, &[], None).await;
        release.send(()).unwrap();
        answer
    };
    let (opened, response) = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        tokio::join!(opening, probe)
    })
    .await
    .unwrap();
    let (listener, ()) = opened.unwrap();
    let (status, _, body) = response.unwrap();
    assert_eq!(status, 503);
    assert!(body.contains("Library opening"));

    // The next request must reach the regular routes on the same port.
    let ready = axum::Router::new().route("/healthz", axum::routing::get(async || "Ready"));
    let serving = tokio::spawn(async move { axum::serve(listener, ready).await });
    let (status, _, body) = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        http(port, "GET", "/healthz", None, &[], None),
    )
    .await
    .unwrap()
    .unwrap();
    serving.abort();
    assert_eq!(status, 200);
    assert_eq!(body, "Ready");
}

/// The desktop's resolver answers every unknown path with `index.html`, as Tauri's does.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_deep_link_through_a_falling_back_resolver_gets_the_transport_marker() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let host = HostMode::Desktop {
        computer: "STUDY-PC".to_owned(),
    };
    let mut state = web_state(&services, host, true, Vec::new());
    state.ui = UiAssets::Embedded(Arc::new(|path: &str| {
        Some(if path.ends_with(".js") {
            UiFile {
                bytes: b"console.log(1)".to_vec(),
                mime: "text/javascript".to_owned(),
            }
        } else {
            UiFile {
                bytes: INDEX.as_bytes().to_vec(),
                mime: "text/html".to_owned(),
            }
        })
    }));
    set_password(&state);
    let signed_in = call(
        &state,
        "POST",
        "/api/login",
        "192.168.1.30",
        &[],
        Some(serde_json::json!({ "password": PASSWORD })),
    )
    .await;
    let cookie = format!("cv_session={}", signed_in.session().unwrap());
    let page = call(
        &state,
        "GET",
        "/library",
        "192.168.1.30",
        &[("cookie", &cookie)],
        None,
    )
    .await;
    assert_eq!(page.status, StatusCode::OK);
    assert!(page.body.contains("__CINEVAULT_TRANSPORT__=\"server\""));
    let script = call(&state, "GET", "/assets/app.js", "192.168.1.30", &[], None).await;
    assert_eq!(script.body, "console.log(1)");
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_embedded_interface_is_served_with_the_session_token() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let host = HostMode::Desktop {
        computer: "STUDY-PC".to_owned(),
    };
    let state = web_state(&services, host, true, Vec::new());
    set_password(&state);
    let signed_in = call(
        &state,
        "POST",
        "/api/login",
        "192.168.1.30",
        &[],
        Some(serde_json::json!({ "password": PASSWORD })),
    )
    .await;
    let cookie = format!("cv_session={}", signed_in.session().unwrap());
    let page = call(
        &state,
        "GET",
        "/movies/1",
        "192.168.1.30",
        &[("cookie", &cookie)],
        None,
    )
    .await;
    assert_eq!(page.status, StatusCode::OK);
    assert!(page.body.contains("__CINEVAULT_TRANSPORT__=\"server\""));
    assert!(page.body.contains("<body>app</body>"));
    let traversal = call(
        &state,
        "GET",
        "/..%2F..%2Fserver-auth.json",
        "192.168.1.30",
        &[("cookie", &cookie)],
        None,
    )
    .await;
    assert!(!traversal.body.contains("argon2"));
    services.shutdown();
}

/// The files a phone installs the app from are fetched without the session cookie, so they are
/// public; the browser shell and the sign-in page link them, and nothing else becomes public.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_app_can_be_installed_from_a_browser() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let mut state = web_state(&services, HostMode::Server, true, Vec::new());
    state.ui = UiAssets::Embedded(Arc::new(|path: &str| match path {
        "manifest.webmanifest" => Some(UiFile {
            bytes: br#"{"name":"CineVault","display":"standalone"}"#.to_vec(),
            mime: String::new(),
        }),
        "sw.js" => Some(UiFile {
            bytes: b"self.addEventListener('fetch', () => {});".to_vec(),
            mime: "text/javascript".to_owned(),
        }),
        "offline.html" => Some(UiFile {
            bytes: b"<html><head></head><body>Can't reach CineVault</body></html>".to_vec(),
            mime: "text/html".to_owned(),
        }),
        "apple-touch-icon.png" | "icon-192.png" | "icon-512.png" => Some(UiFile {
            bytes: b"png".to_vec(),
            mime: "image/png".to_owned(),
        }),
        "assets/app.js" => Some(UiFile {
            bytes: b"console.log(1)".to_vec(),
            mime: "text/javascript".to_owned(),
        }),
        _ => Some(UiFile {
            bytes: INDEX.as_bytes().to_vec(),
            mime: "text/html".to_owned(),
        }),
    }));
    set_password(&state);

    let manifest = call(
        &state,
        "GET",
        "/manifest.webmanifest",
        "192.168.1.30",
        &[],
        None,
    )
    .await;
    assert_eq!(manifest.status, StatusCode::OK);
    assert!(manifest.body.contains("standalone"));
    assert_eq!(
        manifest.headers[header::CONTENT_TYPE],
        "application/manifest+json"
    );
    // Not hashed, so a new version reaches the phone within a day.
    assert_eq!(
        manifest.headers[header::CACHE_CONTROL],
        "public, max-age=86400"
    );
    for icon in ["/apple-touch-icon.png", "/icon-192.png", "/icon-512.png"] {
        let answer = call(&state, "GET", icon, "192.168.1.30", &[], None).await;
        assert_eq!(answer.status, StatusCode::OK, "{icon}");
        assert_eq!(answer.body, "png", "{icon}");
    }
    let script = call(&state, "GET", "/assets/app.js", "192.168.1.30", &[], None).await;
    assert_eq!(
        script.headers[header::CACHE_CONTROL],
        "public, max-age=31536000, immutable"
    );
    // The service worker is checked for a new version on every start.
    let worker = call(&state, "GET", "/sw.js", "192.168.1.30", &[], None).await;
    assert_eq!(worker.status, StatusCode::OK);
    assert_eq!(worker.headers[header::CACHE_CONTROL], "no-cache");
    // The offline page is public and is not the app page: no transport marker, no session token.
    let offline = call(&state, "GET", "/offline.html", "192.168.1.30", &[], None).await;
    assert_eq!(offline.status, StatusCode::OK);
    assert!(offline.body.contains("Can't reach CineVault"));
    assert!(!offline.body.contains("__CINEVAULT_TRANSPORT__"));
    // Any other file still needs a session.
    let other = call(&state, "GET", "/icon-1024.png", "192.168.1.30", &[], None).await;
    assert_eq!(other.status, StatusCode::SEE_OTHER);

    let login = call(&state, "GET", "/login", "192.168.1.30", &[], None).await;
    assert!(login.body.contains(auth::INSTALL_HEAD));
    let (cookie, _) = signed_in(&state).await;
    let page = call(
        &state,
        "GET",
        "/",
        "192.168.1.30",
        &[("cookie", &cookie)],
        None,
    )
    .await;
    assert!(page.body.contains(auth::INSTALL_HEAD));
    assert!(page.body.contains("__CINEVAULT_TRANSPORT__=\"server\""));
    services.shutdown();
}

/// An invoke without `Origin` (a client that is not a browser) is judged by the CSRF token alone;
/// one with a foreign `Origin` is refused even with the token.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn origin_and_token_protect_the_commands() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    set_password(&state);
    let (cookie, csrf) = signed_in(&state).await;
    let body = serde_json::json!({ "cmd": "library_counts", "args": {}, "client": "t" });
    let send = |headers: Vec<(&'static str, String)>| {
        let state = state.clone();
        let body = body.clone();
        async move {
            let headers: Vec<(&str, &str)> = headers
                .iter()
                .map(|(name, value)| (*name, value.as_str()))
                .collect();
            call(
                &state,
                "POST",
                "/api/invoke",
                "192.168.1.30",
                &headers,
                Some(body),
            )
            .await
        }
    };
    let with_token = send(vec![
        ("cookie", cookie.clone()),
        ("x-cinevault-csrf", csrf.clone()),
    ])
    .await;
    assert_eq!(with_token.status, StatusCode::OK);
    assert!(
        with_token.body.contains("\"ok\":true"),
        "{}",
        with_token.body
    );
    let without_token = send(vec![("cookie", cookie.clone())]).await;
    assert_eq!(without_token.status, StatusCode::FORBIDDEN);
    let foreign = send(vec![
        ("cookie", cookie.clone()),
        ("x-cinevault-csrf", csrf.clone()),
        ("origin", "https://evil.example".to_owned()),
    ])
    .await;
    assert_eq!(foreign.status, StatusCode::FORBIDDEN);
    services.shutdown();
}

/// Both framing headers, and a single policy.
fn assert_no_framing(answer: &Answer, what: &str) {
    assert_eq!(
        answer.headers.get(header::X_FRAME_OPTIONS).unwrap(),
        "DENY",
        "{what}"
    );
    let policies: Vec<_> = answer
        .headers
        .get_all(header::CONTENT_SECURITY_POLICY)
        .iter()
        .collect();
    assert_eq!(policies.len(), 1, "{what}");
    assert!(
        policies[0]
            .to_str()
            .unwrap()
            .contains("frame-ancestors 'none'"),
        "{what}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn no_response_may_be_framed() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    let welcome = call(&state, "GET", "/setup", "192.168.1.30", &[], None).await;
    assert_eq!(welcome.status, StatusCode::OK);
    assert_no_framing(&welcome, "welcome page");

    set_password(&state);
    let login = call(&state, "GET", "/login", "192.168.1.30", &[], None).await;
    assert_no_framing(&login, "sign-in page");
    let (cookie, _) = signed_in(&state).await;
    let signed = [("cookie", cookie.as_str())];
    let shell = call(&state, "GET", "/", "192.168.1.30", &signed, None).await;
    assert_eq!(shell.status, StatusCode::OK);
    assert_no_framing(&shell, "shell");
    let image = call(&state, "GET", "/img/1/grid", "192.168.1.30", &signed, None).await;
    assert_no_framing(&image, "image");
    let missing = call(
        &state,
        "GET",
        "/api/media/unknown/0",
        "192.168.1.30",
        &signed,
        None,
    )
    .await;
    assert_eq!(missing.status, StatusCode::NOT_FOUND);
    assert_no_framing(&missing, "404");

    // A title with one small video file in a library folder.
    let folder = state.data_root.join("media").join("Film (2019)");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("Film.mp4"), b"0123456789").unwrap();
    let source = state.data_root.join("media").to_string_lossy().into_owned();
    let directory = folder.to_string_lossy().into_owned();
    let item: i64 = services
        .db()
        .write(move |tx| {
            cv_db::repo::data_sources::insert_source(tx, cv_domain::SourceKind::Movie, &source)?;
            tx.execute_batch("INSERT INTO item (kind, title) VALUES ('movie', 'Film')")?;
            let item = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO media_file (item_id, kind, directory, filename) \
                 VALUES (?1, 'video', ?2, 'Film.mp4')",
                (item, directory),
            )?;
            Ok(item)
        })
        .unwrap();
    let range = [("cookie", cookie.as_str()), ("range", "bytes=0-3")];
    let media = call(
        &state,
        "GET",
        &format!("/api/media/{item}/0"),
        "192.168.1.30",
        &range,
        None,
    )
    .await;
    assert_eq!(media.status, StatusCode::PARTIAL_CONTENT, "{}", media.body);
    assert_eq!(media.body, "0123");
    assert_no_framing(&media, "media range");
    let policy = media.headers.get(header::CONTENT_SECURITY_POLICY).unwrap();
    assert!(
        policy
            .to_str()
            .unwrap()
            .starts_with("sandbox allow-same-origin")
    );
    services.shutdown();
}

const FORWARDING_HEADERS: [&str; 7] = [
    "forwarded",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-real-ip",
    "cf-connecting-ip",
    "true-client-ip",
];

/// A reverse proxy or tunnel on the same computer connects from loopback. Without a trusted
/// proxy, its visitors are not the home network: no welcome page, no setup, no PIN.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_request_through_an_untrusted_proxy_is_not_home() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    for name in FORWARDING_HEADERS {
        let headers = [(name, "203.0.113.7")];
        let page = call(&state, "GET", "/setup", "127.0.0.1", &headers, None).await;
        assert_eq!(page.status, StatusCode::FORBIDDEN, "{name}");
        assert!(page.body.contains("Finish setup from your home network"));
        let body = serde_json::json!({ "password": PASSWORD, "confirm": PASSWORD });
        let posted = call(
            &state,
            "POST",
            "/api/setup",
            "127.0.0.1",
            &headers,
            Some(body),
        )
        .await;
        assert_eq!(posted.status, StatusCode::FORBIDDEN, "{name}");
    }
    assert!(!state.auth.has_password());

    set_password(&state);
    let reset = call(
        &state,
        "POST",
        "/api/reset/start",
        "127.0.0.1",
        &[("x-real-ip", "203.0.113.7")],
        None,
    )
    .await;
    assert_eq!(reset.status, StatusCode::FORBIDDEN);
    assert!(reset.body.contains("home network"));
    assert!(!state.data_root.join(auth::PIN_FILE).exists());
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_trusted_proxy_and_a_port_mapping_are_home() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let trusted: Vec<IpNet> = vec!["127.0.0.1/32".parse().unwrap()];
    let proxied = web_state(&services, HostMode::Server, false, trusted);
    let page = call(
        &proxied,
        "GET",
        "/setup",
        "127.0.0.1",
        &[("x-forwarded-for", "192.168.1.30")],
        None,
    )
    .await;
    assert_eq!(page.status, StatusCode::OK);

    // A container's published port adds no header: the bridge address is the home network.
    let mapped = web_state(&services, HostMode::Server, false, Vec::new());
    let page = call(&mapped, "GET", "/setup", "172.17.0.1", &[], None).await;
    assert_eq!(page.status, StatusCode::OK);
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn home_network_only_refuses_a_tunnel_on_the_same_computer() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let host = HostMode::Desktop {
        computer: "STUDY-PC".to_owned(),
    };
    let state = web_state(&services, host, true, Vec::new());
    set_password(&state);
    let tunnel = call(
        &state,
        "GET",
        "/login",
        "127.0.0.1",
        &[("x-forwarded-for", "198.51.100.4")],
        None,
    )
    .await;
    assert_eq!(tunnel.status, StatusCode::FORBIDDEN);
    assert_eq!(tunnel.body, server::HOME_ONLY);
    let local = call(&state, "GET", "/login", "127.0.0.1", &[], None).await;
    assert_eq!(local.status, StatusCode::OK);
    services.shutdown();
}

/// What the log receives, for the tests that check a warning.
#[derive(Clone, Default)]
struct Captured(Arc<std::sync::Mutex<Vec<u8>>>);

impl std::io::Write for Captured {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_untrusted_proxy_is_logged_once() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    let captured = Captured::default();
    let writer = captured.clone();
    let subscriber = tracing_subscriber::fmt()
        .with_ansi(false)
        .with_writer(move || writer.clone())
        .finish();
    // The handlers run on this thread: `oneshot` is awaited here, not spawned.
    let guard = tracing::subscriber::set_default(subscriber);
    for _ in 0..3 {
        let headers = [("x-forwarded-for", "203.0.113.7")];
        call(&state, "GET", "/setup", "127.0.0.1", &headers, None).await;
    }
    drop(guard);
    let log = String::from_utf8(captured.0.lock().unwrap().clone()).unwrap();
    assert_eq!(log.matches("CINEVAULT_WEB_TRUST_PROXY").count(), 1, "{log}");
    services.shutdown();
}

// --- The server inside the desktop app, over real TCP. ---

/// A one-request HTTP/1.1 client: enough for the tests, with `Connection: close`.
async fn http(
    port: u16,
    method: &str,
    path: &str,
    cookie: Option<&str>,
    extra: &[(&str, &str)],
    body: Option<&str>,
) -> std::io::Result<(u16, String, String)> {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await?;
    let mut request = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\nUser-Agent: test-browser\r\n"
    );
    if let Some(cookie) = cookie {
        request.push_str(&format!("Cookie: {cookie}\r\n"));
    }
    for (name, value) in extra {
        request.push_str(&format!("{name}: {value}\r\n"));
    }
    let body = body.unwrap_or("");
    if !body.is_empty() {
        request.push_str(&format!(
            "Content-Type: application/json\r\nContent-Length: {}\r\n",
            body.len()
        ));
    }
    request.push_str("\r\n");
    request.push_str(body);
    stream.write_all(request.as_bytes()).await?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).await?;
    let text = String::from_utf8_lossy(&raw).into_owned();
    let (head, rest) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
    let status = head
        .split_whitespace()
        .nth(1)
        .and_then(|code| code.parse().ok())
        .unwrap_or(0);
    let body = if head
        .to_ascii_lowercase()
        .contains("transfer-encoding: chunked")
    {
        dechunk(rest)
    } else {
        rest.to_owned()
    };
    Ok((status, head.to_owned(), body))
}

fn dechunk(mut rest: &str) -> String {
    let mut out = String::new();
    while let Some((size, after)) = rest.split_once("\r\n") {
        let Ok(size) = usize::from_str_radix(size.trim(), 16) else {
            break;
        };
        if size == 0 || after.len() < size {
            break;
        }
        out.push_str(&after[..size]);
        rest = after[size..].trim_start_matches("\r\n");
    }
    out
}

fn cookie_of(head: &str) -> Option<String> {
    head.lines()
        .filter_map(|line| line.strip_prefix("set-cookie: "))
        .find_map(|value| value.strip_prefix("cv_session="))
        .and_then(|rest| rest.split(';').next())
        .map(|id| format!("cv_session={id}"))
}

fn shared(services: &Arc<AppServices>) -> Shared {
    Shared {
        services: Arc::clone(services),
        images: ImageContext::from_services(services),
        borrowed: Borrowed::default(),
    }
}

fn options(port: u16) -> EmbedOptions {
    EmbedOptions {
        port,
        lan_only: true,
        computer: "STUDY-PC".to_owned(),
        ui: ui(),
    }
}

/// A port nothing listens on now.
fn free_port() -> u16 {
    std::net::TcpListener::bind(("0.0.0.0", 0))
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

async fn sign_in(port: u16) -> String {
    let body = serde_json::json!({ "password": PASSWORD }).to_string();
    let (status, head, answer) = http(port, "POST", "/api/login", None, &[], Some(&body))
        .await
        .unwrap();
    assert_eq!(status, 200, "{answer}");
    cookie_of(&head).expect("a session cookie")
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_embedded_server_needs_a_password() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let result = embed::start(options(free_port()), shared(&services));
    assert!(matches!(result, Err(StartError::NoPassword)));
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_sign_in_invoke_and_stop_closes_the_port() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let root = services.location().root().to_path_buf();
    embed::set_password(&root, PASSWORD, PASSWORD).unwrap();
    let port = free_port();
    let running = embed::start(options(port), shared(&services)).expect("it starts");
    assert_eq!(running.port(), port);

    let (status, _, page) = http(port, "GET", "/login", None, &[], None).await.unwrap();
    assert_eq!(status, 200);
    assert!(page.contains("Change it in CineVault's Settings on STUDY-PC."));

    let cookie = sign_in(port).await;
    let (status, _, index) = http(port, "GET", "/", Some(&cookie), &[], None)
        .await
        .unwrap();
    assert_eq!(status, 200);
    let csrf = index
        .split("__CINEVAULT_CSRF__=\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .unwrap()
        .to_owned();
    let invoke =
        serde_json::json!({ "cmd": "library_counts", "args": {}, "client": "t" }).to_string();
    let (status, _, answer) = http(
        port,
        "POST",
        "/api/invoke",
        Some(&cookie),
        &[
            ("x-cinevault-csrf", &csrf),
            ("origin", &format!("http://127.0.0.1:{port}")),
        ],
        Some(&invoke),
    )
    .await
    .unwrap();
    assert_eq!(status, 200);
    assert!(answer.contains("\"ok\":true"), "{answer}");
    // Without the token the command does not run.
    let (status, _, _) = http(
        port,
        "POST",
        "/api/invoke",
        Some(&cookie),
        &[],
        Some(&invoke),
    )
    .await
    .unwrap();
    assert_eq!(status, 403);

    let sessions = running.sessions();
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].address, "127.0.0.1");
    assert_eq!(sessions[0].agent, "test-browser");

    running.stop().await;
    assert!(
        tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .is_err(),
        "the port is closed after stop"
    );

    // Switching off ends the sessions: after a new start the old cookie is signed out.
    let again = embed::start(options(port), shared(&services)).expect("it starts again");
    let (status, _, _) = http(port, "GET", "/api/server/info", Some(&cookie), &[], None)
        .await
        .unwrap();
    assert_eq!(status, 401);
    again.stop().await;
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_network_share_commands_answer_not_applicable_in_a_browser() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let root = services.location().root().to_path_buf();
    embed::set_password(&root, PASSWORD, PASSWORD).unwrap();
    let port = free_port();
    let running = embed::start(options(port), shared(&services)).expect("it starts");
    let cookie = sign_in(port).await;
    let (_, _, index) = http(port, "GET", "/", Some(&cookie), &[], None)
        .await
        .unwrap();
    let csrf = index
        .split("__CINEVAULT_CSRF__=\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .unwrap()
        .to_owned();
    let origin = format!("http://127.0.0.1:{port}");

    for (cmd, args) in [
        ("network_share_support", serde_json::json!({})),
        (
            "connect_network_share",
            serde_json::json!({ "input": {
                "address": "smb://nas/movies", "kind": null, "user": "alex",
                "password": "Example-Pass-42", "remember": true
            } }),
        ),
        (
            "connect_network_share_again",
            serde_json::json!({ "input": {
                "id": 1, "user": "alex", "password": "Example-Pass-42", "remember": true
            } }),
        ),
        ("cancel_network_share_connect", serde_json::json!({})),
        ("list_network_shares", serde_json::json!({})),
    ] {
        let invoke = serde_json::json!({ "cmd": cmd, "args": args, "client": "t" }).to_string();
        let (status, _, answer) = http(
            port,
            "POST",
            "/api/invoke",
            Some(&cookie),
            &[("x-cinevault-csrf", &csrf), ("origin", &origin)],
            Some(&invoke),
        )
        .await
        .unwrap();
        assert_eq!(status, 200, "{cmd}: {answer}");
        assert!(answer.contains("\"ok\":false"), "{cmd}: {answer}");
        assert!(answer.contains("not_applicable"), "{cmd}: {answer}");
        assert!(!answer.contains("Example-Pass-42"), "{cmd}: {answer}");
    }
    running.stop().await;
    services.shutdown();
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_port_in_use_is_reported_with_a_free_one() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let root = services.location().root().to_path_buf();
    embed::set_password(&root, PASSWORD, PASSWORD).unwrap();
    let holder = std::net::TcpListener::bind(("0.0.0.0", 0)).unwrap();
    let busy = holder.local_addr().unwrap().port();
    match embed::start(options(busy), shared(&services)) {
        Err(StartError::PortInUse { port, free }) => {
            assert_eq!(port, busy);
            assert_ne!(free, busy);
            let message = StartError::PortInUse { port, free }.to_string();
            assert!(message.contains(&format!("Port {busy} is in use by another program")));
        }
        Err(other) => panic!("expected port in use, got {other}"),
        Ok(running) => {
            running.stop().await;
            panic!("expected port in use");
        }
    }
    assert!(matches!(
        embed::start(options(80), shared(&services)),
        Err(StartError::BadPort)
    ));
    drop(holder);
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_restart_on_another_port_closes_the_old_one_and_ends_sessions() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let root = services.location().root().to_path_buf();
    embed::set_password(&root, PASSWORD, PASSWORD).unwrap();
    let first = free_port();
    let running = embed::start(options(first), shared(&services)).unwrap();
    let cookie = sign_in(first).await;
    running.stop().await;
    let second = free_port();
    let running = embed::start(options(second), shared(&services)).unwrap();
    assert!(
        tokio::net::TcpStream::connect(("127.0.0.1", first))
            .await
            .is_err()
    );
    let (status, _, _) = http(second, "GET", "/login", None, &[], None)
        .await
        .unwrap();
    assert_eq!(status, 200);
    let (status, _, _) = http(second, "GET", "/api/server/info", Some(&cookie), &[], None)
        .await
        .unwrap();
    assert_eq!(status, 401);
    running.stop().await;
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn browsers_are_signed_out_one_by_one_or_all_together() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let root = services.location().root().to_path_buf();
    embed::set_password(&root, PASSWORD, PASSWORD).unwrap();
    let port = free_port();
    let running = embed::start(options(port), shared(&services)).unwrap();
    let phone = sign_in(port).await;
    let tv = sign_in(port).await;
    let sessions = running.sessions();
    assert_eq!(sessions.len(), 2);
    assert!(running.sign_out(&sessions[0].handle));
    let alive = [
        futures_status(port, &phone).await,
        futures_status(port, &tv).await,
    ];
    assert_eq!(alive.iter().filter(|status| **status == 200).count(), 1);
    assert_eq!(alive.iter().filter(|status| **status == 401).count(), 1);
    running.sign_out_all();
    assert_eq!(futures_status(port, &phone).await, 401);
    assert_eq!(futures_status(port, &tv).await, 401);

    // Changing the password from the desktop works at once for the running server.
    embed::set_password(
        &root,
        "the second long password",
        "the second long password",
    )
    .unwrap();
    let body = serde_json::json!({ "password": "the second long password" }).to_string();
    let (status, _, _) = http(port, "POST", "/api/login", None, &[], Some(&body))
        .await
        .unwrap();
    assert_eq!(status, 200);
    running.stop().await;
    services.shutdown();
}

/// Quitting the app (an update, a restart) keeps the browsers signed in.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn quitting_keeps_the_sessions_for_the_next_start() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let root = services.location().root().to_path_buf();
    embed::set_password(&root, PASSWORD, PASSWORD).unwrap();
    let port = free_port();
    let running = embed::start(options(port), shared(&services)).unwrap();
    let cookie = sign_in(port).await;
    running.begin_stop();
    // The quitting server may still hold its port for a moment; the next start takes another.
    let next = free_port();
    let again = embed::start(options(next), shared(&services)).unwrap();
    assert_eq!(futures_status(next, &cookie).await, 200);
    again.stop().await;
    services.shutdown();
}

async fn futures_status(port: u16, cookie: &str) -> u16 {
    http(port, "GET", "/api/server/info", Some(cookie), &[], None)
        .await
        .unwrap()
        .0
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_open_stream_ends_when_browser_access_stops() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let root = services.location().root().to_path_buf();
    embed::set_password(&root, PASSWORD, PASSWORD).unwrap();
    let port = free_port();
    let running = embed::start(options(port), shared(&services)).unwrap();
    let cookie = sign_in(port).await;
    let reader = tokio::spawn({
        let cookie = cookie.clone();
        async move {
            http(
                port,
                "GET",
                "/api/stream?client=a",
                Some(&cookie),
                &[],
                None,
            )
            .await
        }
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let started = std::time::Instant::now();
    running.stop().await;
    // The stream's response ended (the read returned) instead of keeping the stop waiting.
    let answer = tokio::time::timeout(std::time::Duration::from_secs(5), reader)
        .await
        .expect("the stream ends")
        .unwrap();
    assert!(answer.is_ok());
    assert!(started.elapsed() < std::time::Duration::from_secs(5));
    services.shutdown();
}

#[test]
fn the_settings_file_round_trips_and_defaults_to_off() {
    let dir = tempfile::tempdir().unwrap();
    let defaults = BrowserAccessConfig::load(dir.path());
    assert!(!defaults.enabled);
    assert!(defaults.lan_only);
    assert_eq!(defaults.port, embed::DEFAULT_PORT);
    let config = BrowserAccessConfig {
        enabled: true,
        port: 8790,
        lan_only: false,
        keep_in_tray: true,
    };
    config.save(dir.path()).unwrap();
    assert_eq!(BrowserAccessConfig::load(dir.path()), config);
    std::fs::write(dir.path().join(embed::CONFIG_FILE), "{ broken").unwrap();
    assert_eq!(
        BrowserAccessConfig::load(dir.path()),
        BrowserAccessConfig::default()
    );
}

#[test]
fn the_addresses_end_with_localhost() {
    let list = embed::addresses(8787);
    assert_eq!(list.last().unwrap(), "http://localhost:8787");
    for address in &list {
        assert!(address.starts_with("http://") && address.ends_with(":8787"));
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn browser_playlist_and_ranges_follow_part_numbers_without_exposing_paths() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, vec![]);
    set_password(&state);
    let (cookie, _) = signed_in(&state).await;
    let headers = [("cookie", cookie.as_str())];
    let folder = state.data_root.join("media");
    std::fs::create_dir(&folder).unwrap();
    std::fs::write(folder.join("Film CD1.mp4"), b"first").unwrap();
    std::fs::write(folder.join("Film CD2.mp4"), b"second").unwrap();
    let source = folder.to_string_lossy().into_owned();
    let id = services
        .db()
        .write(move |tx| {
            cv_db::repo::data_sources::insert_source(tx, cv_domain::SourceKind::Movie, &source)?;
            tx.execute_batch(
                "INSERT INTO item (kind, title, stacked) VALUES ('movie', 'Film', 1)",
            )?;
            let id = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO media_file (item_id, kind, directory, filename, stacking, video_codec)
            VALUES (?1, 'video', ?2, 'Film CD2.mp4', 2, 'HEVC'), (?1, 'video', ?2, 'Film CD1.mp4', 1, 'AVC')",
                (id, source),
            )?;
            tx.execute_batch(
                "INSERT INTO stream (media_file_id, kind, codec)
                 SELECT id, 'audio', 'AAC' FROM media_file WHERE stacking = 1;
                 INSERT INTO stream (media_file_id, kind, codec)
                 SELECT id, 'subtitle', 'SRT' FROM media_file WHERE stacking = 2;"
            )?;
            Ok(id)
        })
        .unwrap();
    let playlist = format!("/api/media/{id}");
    let peer = "127.0.0.1";
    let unsigned = call(&state, "GET", &playlist, peer, &[], None).await;
    assert_eq!(unsigned.status, StatusCode::UNAUTHORIZED);
    let answer = call(&state, "GET", &playlist, peer, &headers, None).await;
    assert_eq!(answer.status, StatusCode::OK);
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&answer.body).unwrap(),
        serde_json::json!({"title":"Film", "parts":2, "formats":[
            {"mime":"video/mp4","video":"AVC","codecId":"","audio":["AAC"],"subtitles":0},
            {"mime":"video/mp4","video":"HEVC","codecId":"","audio":[],"subtitles":1}
        ]})
    );
    for (part, expected) in ["first", "second"].iter().enumerate() {
        let url = format!("{playlist}/{part}");
        let media = call(&state, "GET", &url, peer, &headers, None).await;
        assert_eq!(media.body, *expected);
        let download = call(&state, "POST", &url, peer, &headers, None).await;
        assert!(
            download.headers[header::CONTENT_DISPOSITION]
                .to_str()
                .unwrap()
                .starts_with("attachment;")
        );
        assert_eq!(download.body, *expected);
    }
    std::fs::rename(folder.join("Film CD2.mp4"), folder.join("removed.mp4")).unwrap();
    let missing = call(&state, "GET", &playlist, peer, &headers, None).await;
    assert_eq!(missing.status, StatusCode::NOT_FOUND);
    services.shutdown();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn shell_and_worker_track_the_same_release_without_caching_session_data() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let mut state = web_state(&services, HostMode::Server, false, vec![]);
    set_password(&state);
    let (cookie, csrf) = signed_in(&state).await;
    let ui = dir.path().join("ui");
    std::fs::create_dir(&ui).unwrap();
    std::fs::write(
        ui.join("sw.js"),
        "self.addEventListener('fetch', () => {});",
    )
    .unwrap();
    state.ui = UiAssets::Folder(ui.clone());
    let mut previous = String::new();
    for bundle in ["first", "next"] {
        let page = format!(
            r#"<html><head><script src="/assets/{bundle}-01234567.js"></script></head></html>"#
        );
        std::fs::write(ui.join("index.html"), page).unwrap();
        let peer = "127.0.0.1";
        let shell = call(
            &state,
            "GET",
            "/movies/1",
            peer,
            &[("cookie", &cookie)],
            None,
        )
        .await;
        let worker = call(&state, "GET", "/sw.js", peer, &[], None).await;
        let probe = call(&state, "HEAD", "/sw.js", peer, &[], None).await;
        let build = probe.headers["x-cinevault-build"].to_str().unwrap();
        assert_ne!(build, previous);
        previous = build.to_owned();
        assert_eq!(shell.headers[header::CACHE_CONTROL], "no-store");
        assert!(
            shell
                .body
                .contains(&format!(r#"window.__CINEVAULT_BUILD__="{build}""#))
        );
        assert!(shell.body.contains(&csrf));
        assert!(
            worker
                .body
                .contains(&format!(r#"self.__CINEVAULT_BUILD__="{build}""#))
        );
        assert!(!worker.body.contains(&csrf));
        assert_eq!(worker.headers[header::CACHE_CONTROL], "no-cache");
    }
    services.shutdown();
}

mod backups;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn library_gaps_deep_link_and_command_share_the_signed_in_library() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    set_password(&state);
    let session = signed_in(&state).await;
    let page = call(
        &state,
        "GET",
        "/gaps",
        "192.168.1.30",
        &[("cookie", &session.0)],
        None,
    )
    .await;
    assert_eq!(page.status, StatusCode::OK);
    assert!(page.body.contains("__CINEVAULT_TRANSPORT__"));
    services
        .db()
        .write(|tx| {
            tx.execute_batch(
                "INSERT INTO item(kind,title,path) VALUES ('show','Local series','/private')",
            )?;
            Ok(())
        })
        .unwrap();
    let result = invoke(&state, &session, "library_gaps", serde_json::json!({})).await;
    assert_eq!(result["ok"], true, "{result}");
    assert_eq!(result["data"]["shows"][0]["title"], "Local series");
    assert_eq!(result["data"]["shows"][0]["coverageKnown"], false);
    assert_eq!(result["data"]["collections"], serde_json::json!([]));
    assert!(!result.to_string().contains("/private"));
    services.shutdown();
}
