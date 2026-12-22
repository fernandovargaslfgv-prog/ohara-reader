use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum JobState {
    Pending,
    Searching,
    AwaitingConfirmation,
    Processing,
    Verified,
    Unchanged,
    Error,
    Cancelled,
}

#[derive(Clone, Debug)]
pub struct Job {
    pub key: String,
    pub server: String,
    pub provider: String,
    pub state: JobState,
}

#[derive(Default)]
pub struct OperationQueue {
    jobs: Mutex<HashMap<String, Job>>,
    provider_next: Mutex<HashMap<String, Instant>>,
}

impl OperationQueue {
    pub fn new() -> Self {
        Self::default()
    }

    /// Atomically reserves a server/provider/item operation. Completed or active keys cannot run twice.
    pub fn begin(&self, server: &str, provider: &str, item: &str) -> Result<String, &'static str> {
        let key = format!("{}\u{1f}{}\u{1f}{}", server, provider, item);
        let mut jobs = self.jobs.lock().map_err(|_| "queue unavailable")?;
        if jobs
            .get(&key)
            .is_some_and(|job| !matches!(job.state, JobState::Error | JobState::Cancelled))
        {
            return Err("duplicate operation");
        }
        jobs.insert(
            key.clone(),
            Job {
                key: key.clone(),
                server: server.into(),
                provider: provider.into(),
                state: JobState::Processing,
            },
        );
        Ok(key)
    }

    pub fn finish(&self, key: &str, state: JobState) {
        if let Ok(mut jobs) = self.jobs.lock() {
            if let Some(job) = jobs.get_mut(key) {
                job.state = state;
            }
        }
    }

    /// Enforces a per-provider minimum interval for callers sharing this process.
    pub fn throttle(&self, provider: &str, interval: Duration) -> Duration {
        let now = Instant::now();
        let mut map = match self.provider_next.lock() {
            Ok(v) => v,
            Err(_) => return Duration::ZERO,
        };
        let next = map.entry(provider.to_string()).or_insert(now);
        let delay = next.saturating_duration_since(now);
        *next = now.max(*next) + interval;
        delay
    }

    pub fn snapshot(&self) -> Vec<Job> {
        self.jobs
            .lock()
            .map(|j| j.values().cloned().collect())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deduplicates_by_server_provider_and_item() {
        let q = OperationQueue::new();
        let k = q.begin("srv-a", "ANILIST", "series-1").unwrap();
        assert!(q.begin("srv-a", "ANILIST", "series-1").is_err());
        assert!(q.begin("srv-b", "ANILIST", "series-1").is_ok());
        q.finish(&k, JobState::Verified);
        assert_eq!(
            q.begin("srv-a", "ANILIST", "series-1").unwrap_err(),
            "duplicate operation"
        );
        assert_eq!(
            q.snapshot().iter().find(|j| j.key == k).unwrap().state,
            JobState::Verified
        );
    }
    #[test]
    fn concurrent_duplicate_reservations_are_atomic() {
        let q = std::sync::Arc::new(OperationQueue::new());
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(8));
        let workers: Vec<_> = (0..8)
            .map(|_| {
                let q = q.clone();
                let barrier = barrier.clone();
                std::thread::spawn(move || {
                    barrier.wait();
                    q.begin("srv", "ANILIST", "series").is_ok()
                })
            })
            .collect();
        assert_eq!(
            workers
                .into_iter()
                .map(|w| w.join().unwrap())
                .filter(|ok| *ok)
                .count(),
            1
        );
    }
    #[test]
    fn throttle_is_provider_scoped() {
        let q = OperationQueue::new();
        let d = q.throttle("ANILIST", Duration::from_secs(2));
        assert_eq!(d, Duration::ZERO);
        assert!(q.throttle("ANILIST", Duration::from_secs(2)) > Duration::ZERO);
        assert_eq!(
            q.throttle("MANGADEX", Duration::from_secs(2)),
            Duration::ZERO
        );
    }
}
