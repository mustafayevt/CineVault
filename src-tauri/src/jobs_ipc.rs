//! Job progress over Tauri Channels, mirrored to the taskbar and dock.
//!
//! The UI opens one [`Channel`] with [`subscribe_job_progress`]. A [`ProgressFeed`] polls the
//! [`JobManager`] at most every 100 ms, so each job is reported at most 10 times a second, and
//! every report is one [`JobProgressUpdate`] carrying only the jobs that changed. The same
//! report moves the Windows taskbar button and the macOS dock tile through the window's
//! progress bar. The DTOs and the hub live in [`cv_ipc::jobs`].

use std::sync::Arc;
use std::time::Duration;

use cv_ipc::jobs::{JobProgressUpdate, ProgressHub};
use cv_jobs::{
    JobId, JobManager, LaneConfig, Lanes, ManagerConfig, Overall, OverallKind, PROGRESS_INTERVAL,
};
// Only the sample job (a development aid) and its tests use these.
#[cfg(any(debug_assertions, test))]
use cv_jobs::{ItemControl, ItemError, ItemWork, JobSpec, LaneId};
use tauri::ipc::Channel;
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Manager, State};

use crate::boot::Boot;

#[cfg(debug_assertions)]
fn small(n: impl TryInto<u32>) -> u32 {
    n.try_into().unwrap_or(u32::MAX)
}

/// How the combined progress looks on the taskbar button (Windows) and the dock tile (macOS).
pub fn taskbar_state(overall: &Overall) -> ProgressBarState {
    let (status, progress) = match overall.kind {
        OverallKind::Idle => (ProgressBarStatus::None, None),
        OverallKind::Indeterminate => (ProgressBarStatus::Indeterminate, None),
        OverallKind::Normal => (ProgressBarStatus::Normal, Some(overall.percent())),
        OverallKind::Paused => (ProgressBarStatus::Paused, Some(overall.percent())),
    };
    ProgressBarState {
        status: Some(status),
        progress: progress.map(u64::from),
    }
}

/// Where the combined progress is shown. The app implements it with the main window.
pub trait Taskbar: Send + Sync {
    fn show(&self, state: ProgressBarState);
}

impl Taskbar for AppHandle {
    fn show(&self, state: ProgressBarState) {
        let Some(window) = self.get_webview_window("main") else {
            return;
        };
        if let Err(error) = window.set_progress_bar(state) {
            tracing::warn!(%error, "could not update the taskbar/dock progress");
        }
    }
}

/// Job services held in Tauri state.
pub struct JobsState {
    pub manager: JobManager,
    pub hub: Arc<ProgressHub>,
}

impl JobsState {
    pub fn new(manager: JobManager) -> Self {
        Self {
            manager,
            hub: Arc::new(ProgressHub::default()),
        }
    }

    /// The job manager of the app services, which keeps its jobs in the library. When the
    /// services could not start, jobs run in memory only.
    pub fn from_boot(boot: &Boot) -> Self {
        Self::new(boot.services().map_or_else(
            || JobManager::new(Lanes::new(LaneConfig::default()), ManagerConfig::default()),
            |services| services.jobs().clone(),
        ))
    }

    /// Runs forever: polls the manager every [`PROGRESS_INTERVAL`], sends changes to the UI and
    /// moves the taskbar/dock progress when the combined figure changes.
    pub async fn run_feed(&self, taskbar: Arc<dyn Taskbar>) {
        self.run_feed_every(PROGRESS_INTERVAL, taskbar).await;
    }

    async fn run_feed_every(&self, interval: Duration, taskbar: Arc<dyn Taskbar>) {
        let manager = self.manager.clone();
        let hub = Arc::clone(&self.hub);
        self.manager
            .progress_feed(interval)
            .run(move |tick| {
                hub.publish(&tick, || manager.list());
                if tick.overall_changed {
                    taskbar.show(taskbar_state(&tick.overall));
                }
            })
            .await;
    }
}

/// Opens the progress stream: the first message holds every job, later ones only what changed,
/// at most 10 per second per job.
#[tauri::command]
#[specta::specta]
pub fn subscribe_job_progress(
    state: State<'_, JobsState>,
    on_progress: Channel<JobProgressUpdate>,
) {
    cv_ipc::jobs::subscribe_job_progress(&state.hub, &state.manager, move |update| {
        on_progress.send(update).is_ok()
    });
}

/// Cancels one job. Returns false when it is unknown or already over.
#[tauri::command]
#[specta::specta]
pub fn cancel_job(state: State<'_, JobsState>, id: u32) -> bool {
    state.manager.cancel(JobId(u64::from(id)))
}

#[cfg(any(debug_assertions, test))]
struct SampleItem(u32);

#[cfg(any(debug_assertions, test))]
impl std::fmt::Display for SampleItem {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "sample item {}", self.0 + 1)
    }
}

#[cfg(any(debug_assertions, test))]
struct SampleWork {
    delay: Duration,
}

#[cfg(any(debug_assertions, test))]
impl ItemWork for SampleWork {
    type Item = SampleItem;

    async fn process(&self, _item: &SampleItem, control: &ItemControl) -> Result<(), ItemError> {
        tokio::select! {
            () = tokio::time::sleep(self.delay) => Ok(()),
            () = control.cancelled() => Err(ItemError::Cancelled),
        }
    }
}

#[cfg(any(debug_assertions, test))]
/// Largest sample job, so a stray call cannot queue unbounded work.
const MAX_SAMPLE_ITEMS: u32 = 1000;
#[cfg(debug_assertions)]
const MAX_SAMPLE_ITEM_MILLIS: u32 = 5000;

/// Starts a job of `items` fake items that each take `item_millis`, to watch progress reach the
/// UI, the taskbar and the dock. Returns the job id. Debug builds only (see `ipc`).
#[cfg(debug_assertions)]
#[tauri::command]
#[specta::specta]
pub async fn start_sample_job(
    state: State<'_, JobsState>,
    items: u32,
    item_millis: u32,
) -> Result<u32, String> {
    let items = items.clamp(1, MAX_SAMPLE_ITEMS);
    let delay = Duration::from_millis(u64::from(item_millis.min(MAX_SAMPLE_ITEM_MILLIS)));
    let handle = state.manager.submit(
        JobSpec::new(format!("Sample job ({items} items)"), LaneId::Cpu),
        SampleWork { delay },
        (0..items).map(SampleItem).collect(),
    );
    Ok(small(handle.id().0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use cv_jobs::{LaneConfig, Lanes, ManagerConfig};
    use std::sync::Mutex;
    use tokio::time::{Instant, sleep};

    #[derive(Default)]
    struct Fake {
        shown: Mutex<Vec<(Instant, ProgressBarState)>>,
    }

    impl Taskbar for Fake {
        fn show(&self, state: ProgressBarState) {
            self.shown.lock().unwrap().push((Instant::now(), state));
        }
    }

    type Received = Arc<Mutex<Vec<(Instant, serde_json::Value)>>>;

    /// A sink that records every message as JSON, as the UI would receive it.
    fn recording_sink() -> (Box<dyn FnMut(JobProgressUpdate) -> bool + Send>, Received) {
        let received: Received = Arc::default();
        let sink = Arc::clone(&received);
        let sink: Box<dyn FnMut(JobProgressUpdate) -> bool + Send> = Box::new(move |update| {
            sink.lock()
                .unwrap()
                .push((Instant::now(), serde_json::to_value(&update).unwrap()));
            true
        });
        (sink, received)
    }

    fn state() -> JobsState {
        JobsState::new(JobManager::new(
            Lanes::new(LaneConfig::default()),
            ManagerConfig::default(),
        ))
    }

    fn start(state: &JobsState, items: u32, item_ms: u64) -> cv_jobs::JobHandle {
        state.manager.submit(
            JobSpec::new("sample", LaneId::Cpu),
            SampleWork {
                delay: Duration::from_millis(item_ms),
            },
            (0..items).map(SampleItem).collect(),
        )
    }

    fn overall(kind: OverallKind, fraction: f64) -> Overall {
        Overall {
            kind,
            fraction,
            active_jobs: 1,
        }
    }

    #[test]
    fn taskbar_shows_nothing_when_idle() {
        let state = taskbar_state(&Overall::IDLE);
        assert!(matches!(state.status, Some(ProgressBarStatus::None)));
        assert_eq!(state.progress, None);
    }

    #[test]
    fn taskbar_shows_the_percentage_while_running() {
        let state = taskbar_state(&overall(OverallKind::Normal, 0.4));
        assert!(matches!(state.status, Some(ProgressBarStatus::Normal)));
        assert_eq!(state.progress, Some(40));
    }

    #[test]
    fn taskbar_uses_the_paused_style_when_everything_is_paused() {
        let state = taskbar_state(&overall(OverallKind::Paused, 0.5));
        assert!(matches!(state.status, Some(ProgressBarStatus::Paused)));
        assert_eq!(state.progress, Some(50));
    }

    #[test]
    fn taskbar_is_indeterminate_until_the_size_is_known() {
        let state = taskbar_state(&overall(OverallKind::Indeterminate, 0.0));
        assert!(matches!(
            state.status,
            Some(ProgressBarStatus::Indeterminate)
        ));
        assert_eq!(state.progress, None);
    }

    #[tokio::test(start_paused = true)]
    async fn channel_receives_job_progress_at_most_ten_times_a_second() {
        let state = Arc::new(state());
        let (sink, received) = recording_sink();
        cv_ipc::jobs::subscribe_job_progress(&state.hub, &state.manager, sink);
        let taskbar = Arc::new(Fake::default());
        let feed = tokio::spawn({
            let state = Arc::clone(&state);
            let taskbar = Arc::clone(&taskbar);
            async move { state.run_feed(taskbar).await }
        });

        let job = start(&state, 1500, 1);
        job.wait().await;
        sleep(Duration::from_millis(300)).await;
        feed.abort();

        let messages = received.lock().unwrap();
        let about_job: Vec<_> = messages
            .iter()
            .filter(|(_, m)| {
                m["jobs"]
                    .as_array()
                    .is_some_and(|jobs| jobs.iter().any(|j| j["name"] == "sample"))
            })
            .collect();
        assert!(
            about_job.len() >= 10,
            "progress must arrive along the way, got {}",
            about_job.len()
        );
        assert!(
            about_job.len() <= 20,
            "1,500 changes in 1.5 s collapse to about 15 messages, got {}",
            about_job.len()
        );
        for pair in about_job.windows(2) {
            assert!(
                pair[1].0 - pair[0].0 >= PROGRESS_INTERVAL,
                "messages closer than 100 ms exceed 10 Hz"
            );
        }
        let last = about_job.last().unwrap().1["jobs"][0].clone();
        assert_eq!(last["state"], "completed");
        assert_eq!(last["done"], 1500);
        assert_eq!(last["total"], 1500);
    }

    #[tokio::test(start_paused = true)]
    async fn taskbar_follows_the_combined_progress_and_clears_at_the_end() {
        let state = Arc::new(state());
        let taskbar = Arc::new(Fake::default());
        let feed = tokio::spawn({
            let state = Arc::clone(&state);
            let taskbar = Arc::clone(&taskbar);
            async move { state.run_feed(taskbar).await }
        });

        let job = start(&state, 10, 100);
        sleep(Duration::from_millis(450)).await;
        state.manager.pause_all();
        sleep(Duration::from_millis(300)).await;
        state.manager.resume_all();
        job.wait().await;
        sleep(Duration::from_millis(300)).await;
        feed.abort();

        let shown = taskbar.shown.lock().unwrap();
        let steps: Vec<(Option<u64>, bool)> = shown
            .iter()
            .map(|(_, s)| {
                (
                    s.progress,
                    matches!(s.status, Some(ProgressBarStatus::Paused)),
                )
            })
            .collect();
        let percentages: Vec<u64> = steps.iter().filter_map(|(p, _)| *p).collect();
        assert!(
            percentages.windows(2).all(|w| w[0] <= w[1]),
            "the bar never moves back: {percentages:?}"
        );
        assert!(
            percentages.iter().any(|p| (30..=60).contains(p)),
            "mid-way progress is shown: {percentages:?}"
        );
        assert!(
            steps.iter().any(|(_, paused)| *paused),
            "the paused style is shown while paused"
        );
        assert!(
            matches!(
                shown.last().unwrap().1.status,
                Some(ProgressBarStatus::None)
            ),
            "the bar is cleared when the job is over"
        );
        // The taskbar changes only when the figure changes: far fewer updates than polls.
        assert!(shown.len() <= 25, "{} taskbar updates", shown.len());
    }

    #[tokio::test(start_paused = true)]
    async fn a_new_subscriber_gets_every_job_first_and_then_changes() {
        let state = Arc::new(state());
        let taskbar = Arc::new(Fake::default());
        let slow = start(&state, 3, 1000);
        let feed = tokio::spawn({
            let state = Arc::clone(&state);
            let taskbar = Arc::clone(&taskbar);
            async move { state.run_feed(taskbar).await }
        });
        sleep(Duration::from_millis(1500)).await;

        let (sink, received) = recording_sink();
        cv_ipc::jobs::subscribe_job_progress(&state.hub, &state.manager, sink);
        assert_eq!(received.lock().unwrap().len(), 1);
        assert_eq!(received.lock().unwrap()[0].1["jobs"][0]["done"], 1);

        slow.wait().await;
        sleep(Duration::from_millis(300)).await;
        feed.abort();
        let messages = received.lock().unwrap();
        assert!(messages.len() >= 2);
        let last = &messages.last().unwrap().1["jobs"][0];
        assert_eq!(last["state"], "completed");
    }
}
