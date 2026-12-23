use super::*;
use serde_json::json;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn backups_require_owner_reauthentication_and_refuse_host_paths() {
    let dir = tempfile::tempdir().unwrap();
    let services = boot(dir.path());
    let state = web_state(&services, HostMode::Server, false, Vec::new());
    set_password(&state);
    let session = signed_in(&state).await;
    let manage = |action, password| {
        invoke(
            &state,
            &session,
            "manage_backups",
            json!({"action":action,"password":password}),
        )
    };
    let denied = manage(
        json!({"kind":"configure","interval_days":1,"keep":7,"folder":dir.path()}),
        "",
    )
    .await;
    assert_eq!(denied["ok"], false);
    let created = manage(json!({"kind":"create"}), "").await;
    assert_eq!(created["ok"], true, "{created}");
    let name = &created["data"]["created"];
    let verified = manage(json!({"kind":"verify","name":name}), "").await;
    let digest = &verified["data"]["report"]["digest"];
    assert!(digest.is_string(), "{verified}");
    let restore = json!({"kind":"schedule","name":name,"digest":digest,"scope":"library"});
    let refused = manage(restore.clone(), "wrong").await;
    assert_eq!(refused["ok"], false);
    let result = manage(restore, PASSWORD).await;
    assert_eq!(result["data"]["pending"], *name, "{result}");
    let canceled = manage(json!({"kind":"cancel"}), "").await;
    assert!(canceled["data"]["pending"].is_null());
    services.shutdown();
}
