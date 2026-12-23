//! The routes and handlers of the browser server, shared by the headless `cinevault-server` and
//! the desktop app's Browser access.
//!
//! [`router`] builds every route over one [`WebState`]; the command bodies are the ones in
//! `cv-ipc`, reached through [`crate::dispatch`].

use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;

use crate::state::{DeleteGuard, UiAssets, WebState, random_token};
use crate::{auth, dispatch, network};
use axum::body::Body;
use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path as UrlPath, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::response::sse::{KeepAlive, Sse};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use cv_artwork::img::{ImageRequest, ImageResponse};
use cv_db::repo::data_sources::list_sources;
use cv_ipc::detail::parse_id;
use ipnet::IpNet;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::fs;
use tokio::io::{AsyncReadExt, AsyncSeekExt, SeekFrom};
use tokio_stream::StreamExt as _;
use tokio_stream::wrappers::ReceiverStream;
use tokio_util::io::ReaderStream;

#[derive(Debug, Deserialize)]
struct InvokeBody {
    cmd: String,
    #[serde(default)]
    args: Value,
    #[serde(default)]
    client: String,
}

pub(crate) fn router(state: WebState) -> Router {
    Router::new()
        .route("/healthz", get(health))
        .route("/login", get(login_page))
        .route("/setup", get(setup_page))
        .route("/api/login", post(login))
        .route("/api/setup", post(setup))
        .route("/api/logout", post(logout))
        .route("/api/reset/start", post(reset_start))
        .route("/api/reset/finish", post(reset_finish))
        .route("/api/server/info", get(server_info))
        .route("/api/server/password", post(server_password))
        .route("/api/server/sign-out-all", post(server_sign_out_all))
        .route("/api/delete/intent", post(delete_intent))
        .route("/api/delete/erase", post(delete_erase))
        .route(
            "/api/artwork/upload",
            post(artwork_upload).layer(DefaultBodyLimit::max(33 * 1024 * 1024)),
        )
        .route(
            "/api/invoke",
            post(invoke).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route("/api/stream", get(stream))
        .route("/img/{key}/{size}", get(image))
        .route("/api/media/{item}", get(playlist))
        .route("/api/media/{item}/{part}", get(media).post(media_download))
        .route("/api/fs/list", get(fs_list))
        .route("/api/fs/mkdir", post(fs_mkdir))
        .route("/api/fs/probe", post(fs_probe))
        .fallback(get(static_file))
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            home_network_guard,
        ))
        .layer(axum::middleware::map_response(no_framing))
        .with_state(state)
}

/// No other site may show a CineVault page in a frame: every response says so, the refusals of
/// the home-network guard included. A handler's own policy already carries `frame-ancestors`.
pub(crate) async fn no_framing(mut response: Response) -> Response {
    let headers = response.headers_mut();
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    if !headers.contains_key(header::CONTENT_SECURITY_POLICY) {
        headers.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("frame-ancestors 'none'"),
        );
    }
    response
}

/// The sentence a request from outside the home network gets while the desktop's "Only devices
/// on my home network" is on.
pub(crate) const HOME_ONLY: &str = "Browser access is limited to your home network.";

/// Refuses every peer outside the home network when the state asks for it. The socket peer
/// decides, and a forwarded request is outside; the desktop trusts no proxy.
async fn home_network_guard(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    if state.lan_only && !from_home_network(&state, request.headers(), peer.ip()) {
        return (StatusCode::FORBIDDEN, HOME_ONLY).into_response();
    }
    next.run(request).await
}

/// Starts the work that feeds the open pages: the item-change relay and the job progress feed.
/// The relay holds the streams weakly, so a stopped server's relay does nothing; the returned
/// task is the progress feed, which the caller aborts on stop.
pub(crate) fn wire(state: &WebState) -> tokio::task::JoinHandle<()> {
    let weak = Arc::downgrade(&state.streams);
    state.services.changes().subscribe(Arc::new(move |change| {
        let Some(streams) = weak.upgrade() else {
            return;
        };
        let payload = json!({
            "items": change.items.iter().map(|id| id.0.to_string()).collect::<Vec<_>>(),
            "parts": change.parts.iter().map(|part| part.as_str()).collect::<Vec<_>>(),
        });
        streams.broadcast_event("items-changed", &payload);
    }));
    let feed_hub = Arc::clone(&state.progress);
    let feed_manager = state.services.jobs().clone();
    let list_manager = feed_manager.clone();
    tokio::spawn(async move {
        feed_manager
            .progress_feed(cv_jobs::PROGRESS_INTERVAL)
            .run(move |tick| {
                feed_hub.publish(&tick, || list_manager.list());
            })
            .await;
    })
}

pub(crate) fn unavailable(reason: &'static str) -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "status": "unavailable", "reason": reason })),
    )
        .into_response()
}

async fn health(State(state): State<WebState>) -> Response {
    // A pooled SQLite connection can outlive the file on disk. Check both without disclosing
    // the library path or database errors to an unsigned caller.
    let db = Arc::clone(state.services.db());
    if !tokio::task::spawn_blocking(move || db.path().is_file() && db.schema_version().is_ok())
        .await
        .unwrap_or(false)
    {
        return unavailable("Library unreadable");
    }
    if matches!(&state.ui, UiAssets::Folder(_))
        && read_ui_file(&state.ui, "index.html").await.is_none()
    {
        return unavailable("Interface unavailable");
    }
    Json(json!({
        "status": "ok",
        "keys": if state.keys_locked { "locked" } else { "configured" }
    }))
    .into_response()
}

pub(crate) fn parse_trust_proxy() -> Vec<IpNet> {
    let Ok(value) = std::env::var("CINEVAULT_WEB_TRUST_PROXY") else {
        return Vec::new();
    };
    value
        .split(',')
        .filter_map(|part| {
            let part = part.trim();
            part.parse::<IpNet>().ok().or_else(|| {
                part.parse::<IpAddr>().ok().map(|ip| {
                    IpNet::new(ip, if ip.is_ipv4() { 32 } else { 128 })
                        .unwrap_or_else(|_| IpNet::new(IpAddr::from([127, 0, 0, 1]), 32).unwrap())
                })
            })
        })
        .collect()
}

fn from_trusted_proxy(peer: IpAddr, trust: &[IpNet]) -> bool {
    trust.iter().any(|net| net.contains(&peer))
}

fn effective_secure(headers: &HeaderMap, peer: IpAddr, trust: &[IpNet]) -> bool {
    from_trusted_proxy(peer, trust)
        && headers
            .get("x-forwarded-proto")
            .and_then(|value| value.to_str().ok())
            == Some("https")
}

fn client_ip(headers: &HeaderMap, peer: IpAddr, trust: &[IpNet]) -> IpAddr {
    if !from_trusted_proxy(peer, trust) {
        return peer;
    }
    let Some(chain) = headers
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
    else {
        return peer;
    };
    let hops: Vec<IpAddr> = chain
        .split(',')
        .filter_map(|value| value.trim().parse().ok())
        .collect();
    // A proxy appends the address it saw to the right. The first address from the right that is
    // not itself a trusted proxy is the client; the leftmost value may be client-supplied.
    for ip in hops.iter().rev() {
        if !from_trusted_proxy(*ip, trust) {
            return *ip;
        }
    }
    hops.first().copied().unwrap_or(peer)
}

fn effective_host(headers: &HeaderMap, peer: IpAddr, trust: &[IpNet]) -> Option<String> {
    let name = if from_trusted_proxy(peer, trust) {
        "x-forwarded-host"
    } else {
        "host"
    };
    headers
        .get(name)
        .or_else(|| headers.get("host"))
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned)
}

fn strip_default_port(value: &str) -> &str {
    value
        .strip_suffix(":80")
        .or_else(|| value.strip_suffix(":443"))
        .unwrap_or(value)
}

fn origin_matches(headers: &HeaderMap, peer: IpAddr, trust: &[IpNet]) -> bool {
    let Some(origin) = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
    else {
        // A non-browser client may omit Origin; the CSRF token still protects the command.
        return true;
    };
    let Some(host) = effective_host(headers, peer, trust) else {
        return false;
    };
    let origin_host = origin.split("://").nth(1).unwrap_or(origin);
    strip_default_port(origin_host).eq_ignore_ascii_case(strip_default_port(&host))
}

fn session_of(state: &WebState, headers: &HeaderMap) -> Option<(String, auth::Session)> {
    let id = auth::cookie(headers, "cv_session")?;
    let session = state.auth.session(&id)?;
    Some((id, session))
}

fn signed_out() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({
            "ok": false,
            "error": { "code": "signed_out", "message": "Your session ended. Sign in again." }
        })),
    )
        .into_response()
}

fn set_cookie(response: &mut Response, value: String) {
    if let Ok(value) = HeaderValue::from_str(&value) {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
}

async fn login_page(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if state.auth.needs_setup() {
        return Redirect::to("/setup").into_response();
    }
    let plain_http =
        !effective_secure(&headers, peer.ip(), &state.trust_proxy) && !loopback_host(&headers);
    axum::response::Html(auth::login_page(plain_http, state.auth.host())).into_response()
}

fn loopback_host(headers: &HeaderMap) -> bool {
    headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|host| {
            let host = host.to_ascii_lowercase();
            host.starts_with("127.") || host.starts_with("localhost") || host.starts_with("[::1]")
        })
}

/// The browser's own words for itself, kept for the session list.
fn user_agent(headers: &HeaderMap) -> String {
    headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_owned()
}

/// Whether the request comes from the home network: the socket peer, or the forwarded client
/// address only when the peer is a trusted proxy. A request that came through a proxy that is not
/// trusted is outside, because every visitor of a local proxy or tunnel arrives from loopback.
fn from_home_network(state: &WebState, headers: &HeaderMap, peer: IpAddr) -> bool {
    if !from_trusted_proxy(peer, &state.trust_proxy) && network::forwarded(headers) {
        if !state.proxy_warned.swap(true, Ordering::Relaxed) {
            tracing::warn!(
                "A request came through a proxy that is not in CINEVAULT_WEB_TRUST_PROXY; it is treated as outside the home network."
            );
        }
        return false;
    }
    network::is_home_address(client_ip(headers, peer, &state.trust_proxy))
}

async fn setup_page(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if !state.auth.needs_setup() {
        return Redirect::to("/login").into_response();
    }
    if !from_home_network(&state, &headers, peer.ip()) {
        return (
            StatusCode::FORBIDDEN,
            axum::response::Html(auth::away_page()),
        )
            .into_response();
    }
    let existing = auth::cookie(&headers, "cv_setup");
    let plain_http =
        !effective_secure(&headers, peer.ip(), &state.trust_proxy) && !loopback_host(&headers);
    match state.auth.claim_setup(existing.as_deref()) {
        Ok(claim) => {
            let mut response = axum::response::Html(auth::setup_page(plain_http)).into_response();
            set_cookie(
                &mut response,
                auth::setup_cookie(
                    &claim,
                    effective_secure(&headers, peer.ip(), &state.trust_proxy),
                ),
            );
            response
        }
        Err(auth::AuthError::SetupClaimed) => (
            StatusCode::CONFLICT,
            "Setup is in progress in another browser. Finish it there.",
        )
            .into_response(),
        Err(_) => Redirect::to("/login").into_response(),
    }
}

#[derive(Debug, Deserialize)]
struct PasswordBody {
    password: String,
}

#[derive(Debug, Deserialize)]
struct SetupBody {
    password: String,
    confirm: String,
}

async fn login(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<PasswordBody>,
) -> Response {
    let client = client_ip(&headers, peer.ip(), &state.trust_proxy).to_string();
    let home = from_home_network(&state, &headers, peer.ip());
    match state
        .auth
        .login(&body.password, &client, &user_agent(&headers), home)
        .await
    {
        Ok((id, _)) => {
            let mut response = Json(json!({ "ok": true })).into_response();
            set_cookie(
                &mut response,
                auth::session_cookie(
                    &id,
                    effective_secure(&headers, peer.ip(), &state.trust_proxy),
                ),
            );
            response
        }
        Err(error) => {
            let status = match error {
                auth::AuthError::TooManyAttempts => StatusCode::TOO_MANY_REQUESTS,
                _ => StatusCode::UNAUTHORIZED,
            };
            (status, Json(json!({ "message": error.to_string() }))).into_response()
        }
    }
}

async fn setup(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<SetupBody>,
) -> Response {
    if !from_home_network(&state, &headers, peer.ip()) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "message": auth::AuthError::NotHomeNetwork.to_string() })),
        )
            .into_response();
    }
    let claim = auth::cookie(&headers, "cv_setup").unwrap_or_default();
    let client = client_ip(&headers, peer.ip(), &state.trust_proxy).to_string();
    match state.auth.set_password(
        &body.password,
        &body.confirm,
        &claim,
        &client,
        &user_agent(&headers),
    ) {
        Ok((id, _)) => {
            let mut response = Json(json!({ "ok": true })).into_response();
            set_cookie(
                &mut response,
                auth::session_cookie(
                    &id,
                    effective_secure(&headers, peer.ip(), &state.trust_proxy),
                ),
            );
            set_cookie(
                &mut response,
                auth::clear_cookie(
                    "cv_setup",
                    effective_secure(&headers, peer.ip(), &state.trust_proxy),
                ),
            );
            response
        }
        Err(error) => {
            let status = match error {
                auth::AuthError::TooShort | auth::AuthError::Mismatch => StatusCode::BAD_REQUEST,
                auth::AuthError::SetupClaimed => StatusCode::CONFLICT,
                _ => StatusCode::FORBIDDEN,
            };
            (status, Json(json!({ "message": error.to_string() }))).into_response()
        }
    }
}

/// The sentence a browser outside the home network gets when it asks for a reset.
const RESET_AWAY: &str =
    "Reset the password from your home network, or run `cinevault-server passwd` on the server.";

/// "Forgot password?": writes a one-time PIN to a file in the data folder. Only on the headless
/// server and only from the home network.
async fn reset_start(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if let auth::HostMode::Desktop { computer } = state.auth.host() {
        let message = auth::AuthError::DesktopReset(computer.clone()).to_string();
        return (StatusCode::FORBIDDEN, Json(json!({ "message": message }))).into_response();
    }
    if !from_home_network(&state, &headers, peer.ip()) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "message": RESET_AWAY })),
        )
            .into_response();
    }
    if !state.auth.has_password() {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "message": "No password is set yet. Open the server to create one." })),
        )
            .into_response();
    }
    let auth = Arc::clone(&state.auth);
    let started = tokio::task::spawn_blocking(move || auth.start_reset()).await;
    match started {
        Ok(Ok(started)) => Json(json!({
            "ok": true,
            "created": started.created,
            "path": started.path.to_string_lossy(),
            "minutes": auth::PIN_LIFETIME.as_secs() / 60,
        }))
        .into_response(),
        Ok(Err(error)) => {
            let status = match error {
                auth::AuthError::ResetTooSoon => StatusCode::TOO_MANY_REQUESTS,
                auth::AuthError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
                _ => StatusCode::FORBIDDEN,
            };
            (status, Json(json!({ "message": error.to_string() }))).into_response()
        }
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[derive(Debug, Deserialize)]
struct ResetBody {
    pin: String,
    password: String,
    confirm: String,
}

/// Sets a new password with the PIN, ends every other session and signs this browser in.
async fn reset_finish(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<ResetBody>,
) -> Response {
    if let auth::HostMode::Desktop { computer } = state.auth.host() {
        let message = auth::AuthError::DesktopReset(computer.clone()).to_string();
        return (StatusCode::FORBIDDEN, Json(json!({ "message": message }))).into_response();
    }
    if !from_home_network(&state, &headers, peer.ip()) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "message": RESET_AWAY })),
        )
            .into_response();
    }
    let client = client_ip(&headers, peer.ip(), &state.trust_proxy).to_string();
    let agent = user_agent(&headers);
    let auth = Arc::clone(&state.auth);
    let finished = tokio::task::spawn_blocking(move || {
        auth.finish_reset(&body.pin, &body.password, &body.confirm, &client, &agent)
    })
    .await;
    match finished {
        Ok(Ok((id, _))) => {
            // Every other browser's streams end with their sessions.
            state.streams.close_all_except(&auth::session_key(&id));
            let mut response = Json(json!({ "ok": true })).into_response();
            set_cookie(
                &mut response,
                auth::session_cookie(
                    &id,
                    effective_secure(&headers, peer.ip(), &state.trust_proxy),
                ),
            );
            response
        }
        Ok(Err(error)) => {
            let status = match error {
                auth::AuthError::TooShort | auth::AuthError::Mismatch => StatusCode::BAD_REQUEST,
                auth::AuthError::Io(_) | auth::AuthError::Hash(_) => {
                    StatusCode::INTERNAL_SERVER_ERROR
                }
                _ => StatusCode::UNAUTHORIZED,
            };
            (status, Json(json!({ "message": error.to_string() }))).into_response()
        }
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn server_info(State(state): State<WebState>, headers: HeaderMap) -> Response {
    let Some((_, _)) = session_of(&state, &headers) else {
        return signed_out();
    };
    let (host, computer) = match state.auth.host() {
        auth::HostMode::Server => ("server", None),
        auth::HostMode::Desktop { computer } => ("desktop", Some(computer.clone())),
    };
    Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "bind": state.bind,
        "port": state.port,
        "sessions": state.auth.live_sessions(),
        "keys": if state.keys_locked { "locked" } else { "configured" },
        "host": host,
        "computer": computer,
    }))
    .into_response()
}

#[derive(Debug, Deserialize)]
struct PasswordChangeBody {
    current: String,
    password: String,
    confirm: String,
}

async fn server_password(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<PasswordChangeBody>,
) -> Response {
    let Some((session_id, session)) = session_of(&state, &headers) else {
        return signed_out();
    };
    let csrf = headers
        .get("x-cinevault-csrf")
        .and_then(|value| value.to_str().ok());
    if csrf != Some(session.csrf.as_str())
        || !origin_matches(&headers, peer.ip(), &state.trust_proxy)
    {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "message": "Reload the page and try again." })),
        )
            .into_response();
    }
    match state
        .auth
        .change_password(&body.current, &body.password, &body.confirm)
        .await
    {
        Ok(()) => {
            state.auth.logout_all_except(Some(&session_id));
            state
                .streams
                .close_all_except(&auth::session_key(&session_id));
            Json(json!({ "ok": true })).into_response()
        }
        Err(error) => {
            let status = match error {
                auth::AuthError::TooShort | auth::AuthError::Mismatch => StatusCode::BAD_REQUEST,
                auth::AuthError::WrongPassword => StatusCode::UNAUTHORIZED,
                _ => StatusCode::FORBIDDEN,
            };
            (status, Json(json!({ "message": error.to_string() }))).into_response()
        }
    }
}

async fn server_sign_out_all(State(state): State<WebState>, headers: HeaderMap) -> Response {
    let Some((session_id, session)) = session_of(&state, &headers) else {
        return signed_out();
    };
    let csrf = headers
        .get("x-cinevault-csrf")
        .and_then(|value| value.to_str().ok());
    if csrf != Some(session.csrf.as_str()) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "message": "Reload the page and try again." })),
        )
            .into_response();
    }
    state.auth.logout_all_except(Some(&session_id));
    state
        .streams
        .close_all_except(&auth::session_key(&session_id));
    Json(json!({ "ok": true })).into_response()
}

async fn logout(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if let Some(id) = auth::cookie(&headers, "cv_session") {
        state.auth.logout(&id);
        state.streams.close_session(&auth::session_key(&id));
    }
    let mut response = Json(json!({ "ok": true })).into_response();
    set_cookie(
        &mut response,
        auth::clear_cookie(
            "cv_session",
            effective_secure(&headers, peer.ip(), &state.trust_proxy),
        ),
    );
    response
}

fn write_gate(
    state: &WebState,
    headers: &HeaderMap,
    peer: IpAddr,
) -> Result<(String, auth::Session), Box<Response>> {
    let Some((id, session)) = session_of(state, headers) else {
        return Err(Box::new(signed_out()));
    };
    let csrf = headers
        .get("x-cinevault-csrf")
        .and_then(|value| value.to_str().ok());
    if csrf != Some(session.csrf.as_str()) || !origin_matches(headers, peer, &state.trust_proxy) {
        return Err(Box::new(
            (
                StatusCode::FORBIDDEN,
                Json(json!({ "message": "Reload the page and try again." })),
            )
                .into_response(),
        ));
    }
    Ok((id, session))
}

#[derive(Debug, Deserialize)]
struct DeleteIntentBody {
    ids: Vec<String>,
    password: String,
}

#[derive(Debug, Deserialize)]
struct DeleteEraseBody {
    ids: Vec<String>,
    intent: String,
    password: String,
}

async fn delete_intent(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<DeleteIntentBody>,
) -> Response {
    if let Err(response) = write_gate(&state, &headers, peer.ip()) {
        return *response;
    }
    if !DeleteGuard::enabled(&state.services) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "code": "not_allowed",
                "message": "Permanent delete is off in Settings › Server."
            })),
        )
            .into_response();
    }
    if !state.auth.check_password(&body.password).await {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "message": "That password is not right." })),
        )
            .into_response();
    }
    let Some(intent) = state.delete_guard.mint(&body.ids) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "The titles could not be read." })),
        )
            .into_response();
    };
    Json(json!({ "intent": intent })).into_response()
}

async fn delete_erase(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<DeleteEraseBody>,
) -> Response {
    if let Err(response) = write_gate(&state, &headers, peer.ip()) {
        return *response;
    }
    if !DeleteGuard::enabled(&state.services) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "code": "not_allowed",
                "message": "Permanent delete is off in Settings › Server."
            })),
        )
            .into_response();
    }
    if !state.auth.check_password(&body.password).await {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "message": "That password is not right." })),
        )
            .into_response();
    }
    if !state.delete_guard.consume(&body.intent, &body.ids) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "code": "not_allowed",
                "message": "The confirmation expired. Ask for it again."
            })),
        )
            .into_response();
    }
    match cv_ipc::history::erase_titles(&state.commands.library, &state.commands.history, body.ids)
        .await
    {
        Ok(report) => Json(report).into_response(),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(
                serde_json::to_value(error)
                    .unwrap_or_else(|_| json!({ "message": "The delete failed." })),
            ),
        )
            .into_response(),
    }
}

pub(crate) fn clean_uploads(data_root: &Path) {
    let Ok(entries) = std::fs::read_dir(data_root.join("tmp")) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with("artwork-") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return Some("png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("jpg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    if bytes.len() >= 12 && (&bytes[4..12] == b"ftypavif" || &bytes[4..12] == b"ftypavis") {
        return Some("avif");
    }
    None
}

async fn artwork_upload(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if let Err(response) = write_gate(&state, &headers, peer.ip()) {
        return *response;
    }
    if body.len() > 32 * 1024 * 1024 {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({ "message": "That image is larger than 32 MiB." })),
        )
            .into_response();
    }
    let Some(extension) = image_extension(&body) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "That file is not an image." })),
        )
            .into_response();
    };
    let folder = state.data_root.join("tmp");
    if let Err(error) = std::fs::create_dir_all(&folder) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "message": error.to_string() })),
        )
            .into_response();
    }
    let path = folder.join(format!("artwork-{}.{extension}", random_token()));
    if let Err(error) = cv_fs::write_atomic_with_mode(&path, &body, 0o600) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "message": error.to_string() })),
        )
            .into_response();
    }
    Json(json!({ "path": path.to_string_lossy() })).into_response()
}

async fn invoke(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<InvokeBody>,
) -> Response {
    let Some((_, session)) = session_of(&state, &headers) else {
        return signed_out();
    };
    let csrf = headers
        .get("x-cinevault-csrf")
        .and_then(|value| value.to_str().ok());
    if csrf != Some(session.csrf.as_str())
        || !origin_matches(&headers, peer.ip(), &state.trust_proxy)
    {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "ok": false,
                "error": { "code": "csrf", "message": "Reload the page and try again." }
            })),
        )
            .into_response();
    }
    match dispatch::dispatch(&state, &body.cmd, &body.args, &body.client).await {
        Ok(data) => Json(json!({ "ok": true, "data": data })).into_response(),
        Err(error) => Json(json!({ "ok": false, "error": error })).into_response(),
    }
}

#[derive(Debug, Deserialize)]
struct ClientQuery {
    #[serde(default)]
    client: String,
}

async fn stream(
    State(state): State<WebState>,
    Query(query): Query<ClientQuery>,
    headers: HeaderMap,
) -> Response {
    let Some((session_id, _)) = session_of(&state, &headers) else {
        return signed_out();
    };
    let client = if query.client.is_empty() {
        "default".to_owned()
    } else {
        query.client
    };
    let last_event_id = headers
        .get("last-event-id")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());
    let key = auth::session_key(&session_id);
    let (replay, receiver) = state.streams.connect(&client, &key, last_event_id);
    let stream =
        tokio_stream::iter(replay.into_iter().map(Ok)).chain(ReceiverStream::new(receiver));
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}

#[derive(Debug, Deserialize)]
struct PathQuery {
    #[serde(default)]
    path: String,
}

#[derive(Debug, Deserialize)]
struct MkdirBody {
    path: String,
}

/// The folders the folder browser and the library-folder commands may reach: `CINEVAULT_WEB_ROOTS`
/// when set, otherwise the data folder, the existing library folders and the usual mount points
/// on Linux. `/` is never a root unless the operator asks for it.
pub(crate) fn allowed_roots(state: &WebState) -> Vec<PathBuf> {
    if let Some(value) = std::env::var_os("CINEVAULT_WEB_ROOTS") {
        let separator = if cfg!(windows) { ';' } else { ':' };
        let roots: Vec<PathBuf> = value
            .to_string_lossy()
            .split(separator)
            .filter(|part| !part.is_empty())
            .map(PathBuf::from)
            .collect();
        if !roots.is_empty() {
            return roots;
        }
    }
    let mut roots = vec![state.data_root.clone()];
    // An existing library folder is where the person already keeps media.
    let db = Arc::clone(state.services.db());
    let sources = db.read(|conn| list_sources(conn, None)).unwrap_or_default();
    roots.extend(sources.into_iter().map(|source| PathBuf::from(source.path)));
    let extra: &[&str] = if cfg!(target_os = "linux") {
        &["/media", "/mnt", "/srv"]
    } else {
        &[]
    };
    roots.extend(extra.iter().map(PathBuf::from));
    roots
}

/// A path as the person should read and type it. On Windows `canonicalize` returns the verbatim
/// form (`\\?\C:\...`), which is valid but confusing in the folder browser.
fn shown_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    text.strip_prefix(r"\\?\")
        .map_or_else(|| text.clone().into_owned(), str::to_owned)
}

/// Whether `path` is inside one of `roots`, compared a path component at a time.
pub(crate) fn path_inside_roots(path: &Path, roots: &[PathBuf]) -> bool {
    roots.iter().any(|root| {
        let root = std::fs::canonicalize(root).unwrap_or_else(|_| root.clone());
        path.starts_with(root)
    })
}

#[derive(Debug, Deserialize)]
struct ProbeBody {
    path: String,
}

async fn fs_probe(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<ProbeBody>,
) -> Response {
    if let Err(response) = write_gate(&state, &headers, peer.ip()) {
        return *response;
    }
    let path = PathBuf::from(body.path.trim());
    let Ok(folder) = tokio::fs::canonicalize(&path).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "writable": false, "message": "That folder does not exist." })),
        )
            .into_response();
    };
    let roots = allowed_roots(&state);
    if !path_inside_roots(&folder, &roots) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "writable": false,
                "message": "That folder is outside the folders this server may browse."
            })),
        )
            .into_response();
    }
    let probe = folder.join(format!(".cinevault-probe-{}", random_token()));
    match tokio::fs::write(&probe, b"probe").await {
        Ok(()) => {
            let _ = tokio::fs::remove_file(&probe).await;
            Json(json!({ "writable": true })).into_response()
        }
        Err(_) => (
            StatusCode::FORBIDDEN,
            Json(json!({
                "writable": false,
                "message": "This folder is not writable by the server."
            })),
        )
            .into_response(),
    }
}

async fn fs_list(
    State(state): State<WebState>,
    Query(query): Query<PathQuery>,
    headers: HeaderMap,
) -> Response {
    if session_of(&state, &headers).is_none() {
        return signed_out();
    }
    let roots = allowed_roots(&state);
    let requested = if query.path.trim().is_empty() {
        // Open where the media is, not in the data folder, when such a root exists.
        roots
            .iter()
            .find(|root| **root != state.data_root && root.is_dir())
            .or_else(|| roots.first())
            .cloned()
            .unwrap_or_else(|| state.data_root.clone())
    } else {
        PathBuf::from(query.path.trim())
    };
    if !requested.is_absolute() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "The folder must be an absolute path." })),
        )
            .into_response();
    }
    let Ok(folder) = tokio::fs::canonicalize(&requested).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "message": "That folder does not exist." })),
        )
            .into_response();
    };
    if !path_inside_roots(&folder, &roots) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "message": "That folder is outside the folders this server may browse."
            })),
        )
            .into_response();
    }
    let Ok(mut entries) = tokio::fs::read_dir(&folder).await else {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "message": "That folder cannot be read." })),
        )
            .into_response();
    };
    let mut folders = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let Ok(file_type) = entry.file_type().await else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        folders.push(json!({
            "name": entry.file_name().to_string_lossy(),
            "path": shown_path(&entry.path()),
        }));
    }
    folders.sort_by(|a, b| {
        a["name"]
            .as_str()
            .unwrap_or("")
            .to_lowercase()
            .cmp(&b["name"].as_str().unwrap_or("").to_lowercase())
    });
    let parent = folder
        .parent()
        .filter(|parent| path_inside_roots(parent, &roots))
        .map(shown_path);
    // The roots the picker offers as shortcuts: the ones that exist, each once.
    let mut shortcuts: Vec<String> = Vec::new();
    for root in &roots {
        if let Ok(root) = std::fs::canonicalize(root) {
            let root = shown_path(&root);
            if !shortcuts.contains(&root) {
                shortcuts.push(root);
            }
        }
    }
    Json(json!({
        "path": shown_path(&folder),
        "parent": parent,
        "roots": shortcuts,
        "folders": folders,
    }))
    .into_response()
}

async fn fs_mkdir(
    State(state): State<WebState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<MkdirBody>,
) -> Response {
    let Some((_, session)) = session_of(&state, &headers) else {
        return signed_out();
    };
    let csrf = headers
        .get("x-cinevault-csrf")
        .and_then(|value| value.to_str().ok());
    if csrf != Some(session.csrf.as_str())
        || !origin_matches(&headers, peer.ip(), &state.trust_proxy)
    {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "message": "Reload the page and try again." })),
        )
            .into_response();
    }
    let path = PathBuf::from(body.path.trim());
    if !path.is_absolute() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "The folder must be an absolute path." })),
        )
            .into_response();
    }
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "That is not a folder name." })),
        )
            .into_response();
    };
    if name.starts_with('.') {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "A folder name cannot start with a dot." })),
        )
            .into_response();
    }
    let roots = allowed_roots(&state);
    let Some(parent) = path.parent() else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "message": "That folder has no parent." })),
        )
            .into_response();
    };
    let Ok(parent) = tokio::fs::canonicalize(parent).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "message": "The parent folder does not exist." })),
        )
            .into_response();
    };
    if !path_inside_roots(&parent, &roots) {
        return (
            StatusCode::FORBIDDEN,
            Json(
                json!({ "message": "That folder is outside the folders this server may browse." }),
            ),
        )
            .into_response();
    }
    let target = parent.join(name);
    if target.exists() {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "message": "That folder already exists." })),
        )
            .into_response();
    }
    match tokio::fs::create_dir(&target).await {
        Ok(()) => Json(json!({ "path": target.to_string_lossy() })).into_response(),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "message": error.to_string() })),
        )
            .into_response(),
    }
}

/// Give the browser the number of parts, never file-system paths. Each part still goes through
/// the session, path and range checks when the player requests its bytes.
async fn playlist(
    State(state): State<WebState>,
    UrlPath(item): UrlPath<String>,
    headers: HeaderMap,
) -> Response {
    if session_of(&state, &headers).is_none() {
        return signed_out();
    }
    let Some(playlist) = video_files(&state, &item).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mut formats = Vec::with_capacity(playlist.files.len());
    for path in &playlist.files {
        let file = playlist.metadata.iter().find(|file| file.path() == *path);
        let Some(path) = library_video(&state, path).await else {
            return StatusCode::NOT_FOUND.into_response();
        };
        if !tokio::fs::metadata(&path)
            .await
            .is_ok_and(|file| file.is_file() && file.len() > 0)
        {
            return StatusCode::NOT_FOUND.into_response();
        }
        // Native track indexes are browser-specific. Only report the recorded formats and
        // counts, never a guessed mapping of MediaInfo indexes to browser controls.
        formats.push(json!({
            "mime": media_type(&path),
            "video": file.map_or("", |f| f.video_codec.as_str()),
            "codecId": file.map_or("", |f| f.codec_id.as_str()),
            "audio": file.into_iter().flat_map(|f| &f.audio_streams).map(|s| &s.codec).collect::<Vec<_>>(),
            "subtitles": file.map_or(0, |f| f.subtitles.len()),
        }));
    }
    (
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(json!({"title": playlist.title, "parts": playlist.files.len(), "formats": formats})),
    )
        .into_response()
}

/// Plays a title in the browser: the file streams inline, so a `<video>` element can seek.
async fn media(
    State(state): State<WebState>,
    UrlPath((item, part)): UrlPath<(String, u32)>,
    headers: HeaderMap,
) -> Response {
    serve_media(&state, &item, part, &headers, false).await
}

/// Downloads a title's file: the same bytes, always as an attachment, so a browser saves it
/// instead of opening the player. Ranges are answered like the inline route's.
async fn media_download(
    State(state): State<WebState>,
    UrlPath((item, part)): UrlPath<(String, u32)>,
    headers: HeaderMap,
) -> Response {
    serve_media(&state, &item, part, &headers, true).await
}

async fn serve_media(
    state: &WebState,
    item: &str,
    part: u32,
    headers: &HeaderMap,
    download: bool,
) -> Response {
    let Some((session_id, _)) = session_of(state, headers) else {
        return signed_out();
    };
    let Some(playlist) = video_files(state, item).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some(path) = playlist.files.get(part as usize) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some(canonical) = library_video(state, path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(mut file) = tokio::fs::File::open(&canonical).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(metadata) = file.metadata().await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let total = metadata.len();
    if !metadata.is_file() || total == 0 {
        return StatusCode::NOT_FOUND.into_response();
    }
    let asked = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let range = asked.and_then(|value| parse_range(value, total));
    if asked.is_some_and(|value| value.starts_with("bytes=")) && range.is_none() {
        // A range past the end is answered as RFC 9110 says, not with the whole file.
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{total}"))
            .body(Body::empty())
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }
    let (status, start, end) = match range {
        Some((start, end)) => (StatusCode::PARTIAL_CONTENT, start, end),
        None => (StatusCode::OK, 0, total - 1),
    };
    if file.seek(SeekFrom::Start(start)).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let length = end - start + 1;
    // The stream belongs to the session that asked for it: signing out, a password change or
    // "sign out every session" ends a playback or download that is still running. The check runs
    // once per 64 KiB chunk.
    let auth = Arc::clone(&state.auth);
    let chunks = ReaderStream::with_capacity(file.take(length), 64 * 1024)
        .take_while(move |_| auth.is_live(&session_id));
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, media_type(&canonical))
        .header(header::CONTENT_LENGTH, length.to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "private, no-store")
        .header("x-content-type-options", "nosniff")
        // No scripts, forms or plugins in a document opened from this address. A bare `sandbox`
        // also made the origin opaque, so the browser's own player document was refused its
        // video by CORS and Play showed an empty player.
        .header(header::CONTENT_SECURITY_POLICY, MEDIA_CSP);
    if download {
        builder = builder.header(header::CONTENT_DISPOSITION, attachment_name(&canonical));
    }
    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{total}"),
        );
    }
    builder
        .body(Body::from_stream(chunks))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

/// The policy on a media response: sandboxed, but keeping the server's origin so the browser's
/// player document may load the video it shows, and never in another site's frame.
const MEDIA_CSP: &str = "sandbox allow-same-origin; frame-ancestors 'none'";

/// `attachment; filename="…"; filename*=UTF-8''…`, with a quoted and an RFC 5987 name so a
/// release name with spaces, quotes or accents saves under its own name.
fn attachment_name(path: &Path) -> String {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy())
        .unwrap_or_default();
    let quoted: String = name
        .chars()
        .map(|character| match character {
            '"' | '\\' | '\r' | '\n' => '_',
            other => other,
        })
        .collect();
    let mut encoded = String::new();
    for byte in name.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                encoded.push(char::from(*byte));
            }
            other => encoded.push_str(&format!("%{other:02X}")),
        }
    }
    format!("attachment; filename=\"{quoted}\"; filename*=UTF-8''{encoded}")
}

fn parse_range(value: &str, total: u64) -> Option<(u64, u64)> {
    let value = value.strip_prefix("bytes=")?;
    let (start, end) = value.split_once('-')?;
    let start = start.trim().parse::<u64>().ok()?;
    let end = if end.trim().is_empty() {
        total - 1
    } else {
        end.trim().parse::<u64>().ok()?.min(total - 1)
    };
    (start <= end && start < total).then_some((start, end))
}

fn media_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "avi" => "video/x-msvideo",
        "ts" | "m2ts" => "video/mp2t",
        _ => "application/octet-stream",
    }
}

struct Playlist {
    title: String,
    metadata: Vec<cv_domain::MediaFile>,
    files: Vec<PathBuf>,
}

/// Use the desktop player's part numbers, filename fallback and disc index selection. Never
/// launch a player on the server. A media request resolves the list again in case of a rename.
async fn video_files(state: &WebState, item: &str) -> Option<Playlist> {
    use cv_app::playback::{play_input, player::PlayInput};
    let id = parse_id(item).ok()?;
    let db = Arc::clone(state.services.db());
    tokio::task::spawn_blocking(move || {
        let item = db
            .read(|conn| cv_db::repo::items::get_item(conn, id))
            .ok()??;
        let files = match play_input(&item, &Path::exists).ok()? {
            PlayInput::Files(files) => files,
            PlayInput::Disc { entry, .. } => vec![entry?],
        };
        Some(Playlist {
            title: item.core.title,
            metadata: item.core.media_files,
            files,
        })
    })
    .await
    .ok()?
}

async fn library_video(state: &WebState, path: &Path) -> Option<PathBuf> {
    let canonical = tokio::fs::canonicalize(path).await.ok()?;
    inside_library(state, &canonical).await.then_some(canonical)
}

async fn inside_library(state: &WebState, path: &Path) -> bool {
    let db = Arc::clone(state.services.db());
    let sources =
        tokio::task::spawn_blocking(move || db.read(|conn| list_sources(conn, None))).await;
    let Ok(Ok(sources)) = sources else {
        return false;
    };
    sources.iter().any(|source| {
        let root =
            std::fs::canonicalize(&source.path).unwrap_or_else(|_| PathBuf::from(&source.path));
        path.starts_with(root)
    })
}

async fn image(State(state): State<WebState>, uri: Uri, headers: HeaderMap) -> Response {
    if session_of(&state, &headers).is_none() {
        return signed_out();
    }
    let Some(service) = state.images.service().cloned() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    let path = uri.path().to_owned();
    let if_none_match = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let answer = tokio::task::spawn_blocking(move || {
        service.handle(&ImageRequest {
            method: "GET",
            path: &path,
            if_none_match: if_none_match.as_deref(),
        })
    })
    .await;
    let Ok(answer) = answer else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    image_response(answer)
}

fn image_response(answer: ImageResponse) -> Response {
    let mut builder = Response::builder().status(answer.status);
    for (name, value) in &answer.headers {
        if name.eq_ignore_ascii_case("cache-control") {
            // The desktop protocol may be cached publicly; the browser route is per-session.
            builder = builder.header(*name, value.replace("public", "private"));
        } else {
            builder = builder.header(*name, value);
        }
    }
    builder = builder.header(header::VARY, "Cookie");
    builder
        .body(Body::from(answer.body))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

/// The content type of an interface file, by its extension.
fn ui_mime(path: &str) -> &'static str {
    match Path::new(path)
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("")
    {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "webmanifest" => "application/manifest+json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ico" => "image/x-icon",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// Reads one interface file: `(bytes, content type, is index.html)`. An unknown path answers
/// with `index.html`, so a deep link opens the page and the router takes it from there.
async fn read_ui_file(ui: &UiAssets, requested: &str) -> Option<(Vec<u8>, String, bool)> {
    let wanted = if requested.is_empty() {
        "index.html"
    } else {
        requested
    };
    match ui {
        UiAssets::Folder(folder) => {
            let root = tokio::fs::canonicalize(folder).await.ok()?;
            let mut file = root.join(wanted);
            if !file.is_file() {
                file = root.join("index.html");
            }
            let canonical = tokio::fs::canonicalize(&file).await.ok()?;
            // A symlink inside the interface folder must not point at the library either.
            if !canonical.starts_with(&root) {
                return None;
            }
            let body = fs::read(&canonical).await.ok()?;
            let name = canonical.to_string_lossy().into_owned();
            let is_index = canonical
                .file_name()
                .is_some_and(|name| name == "index.html");
            Some((body, ui_mime(&name).to_owned(), is_index))
        }
        UiAssets::Embedded(resolve) => {
            let resolve = Arc::clone(resolve);
            let wanted = wanted.to_owned();
            tokio::task::spawn_blocking(move || {
                if let Some(file) = resolve(&wanted) {
                    let mime = if file.mime.is_empty() {
                        ui_mime(&wanted).to_owned()
                    } else {
                        file.mime
                    };
                    // The app's resolver answers an unknown path (a deep link such as
                    // `/library`) with `index.html` itself. The only other HTML file of the
                    // build is the offline page, so any other HTML answer is the page that needs
                    // the transport marker.
                    let is_index = wanted == "index.html"
                        || (mime.starts_with("text/html") && wanted != OFFLINE_PAGE);
                    return Some((file.bytes, mime, is_index));
                }
                let index = resolve("index.html")?;
                Some((index.bytes, ui_mime("index.html").to_owned(), true))
            })
            .await
            .ok()
            .flatten()
        }
    }
}

/// The interface files with fixed names that a browser fetches without the session cookie: the
/// icons, the manifest an installed app starts from (browsers fetch it without cookies), the
/// service worker with its "Can't reach CineVault" page, and `robots.txt`.
const PUBLIC_FILES: [&str; 9] = [
    "favicon.ico",
    "favicon.svg",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "manifest.webmanifest",
    SERVICE_WORKER,
    OFFLINE_PAGE,
    "robots.txt",
];

/// The service worker script. The browser checks it for a new version on every start.
const SERVICE_WORKER: &str = "sw.js";

/// The page the service worker shows when the server does not answer.
const OFFLINE_PAGE: &str = "offline.html";

/// Hash the build's public asset references before injecting any session-specific script.
/// The desktop resolver can add a new nonce on each request, so never hash the entire document.
fn build_id(index: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut digest = Sha256::new();
    digest.update(env!("CARGO_PKG_VERSION"));
    for path in String::from_utf8_lossy(index).split(['"', '\'']) {
        if path.starts_with("/assets/") {
            digest.update(path);
        }
    }
    digest
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

async fn static_file(State(state): State<WebState>, uri: Uri, headers: HeaderMap) -> Response {
    let requested = uri.path().trim_start_matches('/');
    // Nothing but a plain relative path may reach the file system. `..`, an absolute path and a
    // Windows prefix are refused before any join, so an encoded or literal traversal cannot
    // escape the interface folder.
    let relative = Path::new(requested);
    if relative
        .components()
        .any(|component| !matches!(component, std::path::Component::Normal(_)))
        || requested.contains('\\')
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    // Only the hashed build files and the files that install the app are public; they hold no
    // library data. Everything else needs a session, including a page opened by a deep link.
    let is_hashed = relative
        .components()
        .next()
        .is_some_and(|component| component.as_os_str() == "assets");
    let is_asset = is_hashed || PUBLIC_FILES.contains(&requested);
    let session = if is_asset {
        None
    } else {
        session_of(&state, &headers)
    };
    if !is_asset && session.is_none() {
        if state.auth.needs_setup() {
            return Redirect::to("/setup").into_response();
        }
        // The whole address, so a deep link keeps its filters and view after signing in.
        let target = uri
            .path_and_query()
            .map_or(uri.path(), |value| value.as_str());
        let next =
            percent_encoding::utf8_percent_encode(target, percent_encoding::NON_ALPHANUMERIC);
        return Redirect::to(&format!("/login?next={next}")).into_response();
    }
    let Some((mut body, mime, is_index)) = read_ui_file(&state.ui, requested).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    // A deep link may fall back to the browser shell. A missing bundle or install file
    // must never turn into a successful HTML response that the browser caches as an asset.
    if is_asset && is_index {
        return (StatusCode::NOT_FOUND, [(header::CACHE_CONTROL, "no-store")]).into_response();
    }
    let mut worker_build = None;
    if requested == SERVICE_WORKER {
        let Some((index, _, true)) = read_ui_file(&state.ui, "index.html").await else {
            return unavailable("Interface unavailable");
        };
        let build = build_id(&index);
        let mut script = format!("self.__CINEVAULT_BUILD__=\"{build}\";\n").into_bytes();
        script.extend_from_slice(&body);
        body = script;
        worker_build = Some(build);
    }
    if is_index {
        let build = build_id(&body);
        let csrf = session
            .as_ref()
            .map(|(_, session)| session.csrf.as_str())
            .unwrap_or("");
        let marker = format!(
            "{install}<script>window.__CINEVAULT_BUILD__=\"{build}\";window.__CINEVAULT_TRANSPORT__=\"server\";window.__CINEVAULT_CSRF__=\"{csrf}\";</script>",
            install = auth::INSTALL_HEAD,
        );
        let text = String::from_utf8_lossy(&body).replace("</head>", &format!("{marker}</head>"));
        body = text.into_bytes();
    }
    let cache = if is_index {
        "no-store"
    } else if requested == SERVICE_WORKER {
        // Never from the HTTP cache, so an updated worker reaches an installed app on its next start.
        "no-cache"
    } else if is_hashed {
        "public, max-age=31536000, immutable"
    } else if is_asset {
        // The same name may hold a new file after an update, so for a day only.
        "public, max-age=86400"
    } else {
        "no-store"
    };
    let mut response = (
        [
            (header::CACHE_CONTROL, cache),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        body,
    )
        .into_response();
    if let Some(build) = worker_build.and_then(|build| HeaderValue::from_str(&build).ok()) {
        response.headers_mut().insert("x-cinevault-build", build);
    }
    if let Ok(value) = HeaderValue::from_str(&mime) {
        response.headers_mut().insert(header::CONTENT_TYPE, value);
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges_are_closed_and_clamped() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_range("bytes=900-2000", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("bytes=99-1", 1000), None);
        assert_eq!(parse_range("not a range", 1000), None);
    }

    #[test]
    fn media_types_are_an_allowlist() {
        assert_eq!(media_type(Path::new("film.mkv")), "video/x-matroska");
        assert_eq!(media_type(Path::new("film.MP4")), "video/mp4");
        assert_eq!(
            media_type(Path::new("notes.strm")),
            "application/octet-stream"
        );
        assert_eq!(
            media_type(Path::new("no-extension")),
            "application/octet-stream"
        );
    }

    #[test]
    fn a_download_saves_under_the_file_name() {
        let name = attachment_name(Path::new("/media/Film (2019)/Film.mkv"));
        assert_eq!(
            name,
            "attachment; filename=\"Film.mkv\"; filename*=UTF-8''Film.mkv"
        );
        let awkward = attachment_name(Path::new("/media/Blade Runner \"Final\".mkv"));
        assert!(awkward.contains("filename=\"Blade Runner _Final_.mkv\""));
        assert!(awkward.contains("Blade%20Runner%20%22Final%22.mkv"));
    }

    #[test]
    fn the_folder_browser_shows_plain_paths() {
        assert_eq!(shown_path(Path::new(r"\\?\C:\Media")), r"C:\Media");
        assert_eq!(shown_path(Path::new(r"\\?\UNC\nas\share")), r"\\nas\share");
        assert_eq!(shown_path(Path::new("/media/movies")), "/media/movies");
    }

    #[test]
    fn a_same_origin_matches_the_host() {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_static("nas:8787"));
        headers.insert(header::ORIGIN, HeaderValue::from_static("http://nas:8787"));
        let peer = IpAddr::from([127, 0, 0, 1]);
        assert!(origin_matches(&headers, peer, &[]));
        headers.insert(
            header::ORIGIN,
            HeaderValue::from_static("http://evil.example"),
        );
        assert!(!origin_matches(&headers, peer, &[]));
    }
}
