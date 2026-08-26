//! Кэш статуса сети с TTL (урок legacy №10: socket-проверка на каждое
//! обновление UI заменена кэшем). Фоновый монитор с событием
//! `app://net_status` живёт в src-tauri — ядро без Tauri-рантайма.

use std::future::Future;
use std::pin::Pin;
use std::time::{Duration, Instant};

use tokio::sync::Mutex;

pub const DEFAULT_TTL: Duration = Duration::from_secs(30);

/// TCP-проверка в стиле legacy (`8.8.8.8:53`, таймаут 1 с).
pub async fn check_online() -> bool {
    let addr = "8.8.8.8:53";
    let timeout = tokio::time::timeout(Duration::from_secs(1), async move {
        tokio::net::TcpStream::connect(addr).await
    })
    .await;
    matches!(timeout, Ok(Ok(_)))
}

pub type Checker = Box<dyn Fn() -> Pin<Box<dyn Future<Output = bool> + Send>> + Send + Sync>;

/// Кэшированный статус сети: повторные проверки в пределах TTL не делают запрос.
pub struct NetMonitor {
    ttl: Duration,
    state: Mutex<Option<(Instant, bool)>>,
    checker: Checker,
}

impl Default for NetMonitor {
    fn default() -> Self {
        Self::new(DEFAULT_TTL)
    }
}

impl NetMonitor {
    pub fn new(ttl: Duration) -> Self {
        Self::new_with_checker(ttl, Box::new(|| Box::pin(check_online())))
    }

    pub fn new_with_checker(ttl: Duration, checker: Checker) -> Self {
        Self {
            ttl,
            state: Mutex::new(None),
            checker,
        }
    }

    /// Текущий статус (из кэша, без проверки).
    pub async fn cached(&self) -> Option<bool> {
        let state = self.state.lock().await;
        state
            .filter(|(ts, _)| ts.elapsed() < self.ttl)
            .map(|(_, online)| online)
    }

    /// Статус с учётом TTL: свежий кэш возвращается без новой проверки.
    pub async fn is_online(&self) -> bool {
        if let Some(online) = self.cached().await {
            return online;
        }
        let online = (self.checker)().await;
        *self.state.lock().await = Some((Instant::now(), online));
        online
    }

    /// Сброс кэша (следующий запрос сделает новую проверку).
    pub async fn invalidate(&self) {
        *self.state.lock().await = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Arc;

    fn counting_monitor(ttl: Duration, value: bool) -> (NetMonitor, Arc<AtomicU32>) {
        let calls = Arc::new(AtomicU32::new(0));
        let calls_for_checker = calls.clone();
        let monitor = NetMonitor::new_with_checker(
            ttl,
            Box::new(move || {
                let calls = calls_for_checker.clone();
                Box::pin(async move {
                    calls.fetch_add(1, Ordering::SeqCst);
                    value
                })
            }),
        );
        (monitor, calls)
    }

    #[tokio::test]
    async fn caches_within_ttl() {
        let (m, calls) = counting_monitor(Duration::from_secs(30), true);
        assert!(m.is_online().await);
        assert!(m.is_online().await);
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert_eq!(m.cached().await, Some(true));
    }

    #[tokio::test]
    async fn rechecks_after_ttl_expiry() {
        let (m, calls) = counting_monitor(Duration::from_millis(1), false);
        assert!(!m.is_online().await);
        tokio::time::sleep(Duration::from_millis(5)).await;
        assert!(!m.is_online().await);
        assert_eq!(calls.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn invalidate_forces_recheck() {
        let (m, calls) = counting_monitor(Duration::from_secs(30), true);
        m.is_online().await;
        m.invalidate().await;
        assert_eq!(m.cached().await, None);
        m.is_online().await;
        assert_eq!(calls.load(Ordering::SeqCst), 2);
    }
}
