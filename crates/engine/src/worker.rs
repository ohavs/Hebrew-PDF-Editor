//! The thread that owns PDFium, and the queue in front of it.

use std::collections::VecDeque;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::sync::{mpsc, Arc, Condvar, Mutex, MutexGuard};

use crate::document::State;
use crate::Error;

/// Enough for the pages on a tall screen plus their neighbours. During a fast
/// fling older requests are for pages already gone, and are dropped.
const MAX_RENDERS: usize = 12;

type Job = Box<dyn FnOnce(&mut State) + Send>;

#[derive(Default)]
struct Queue {
    commands: VecDeque<Job>,
    /// Dropping a render job drops its reply channel, which tells the caller.
    renders: VecDeque<Job>,
    closed: bool,
}

struct Shared {
    queue: Mutex<Queue>,
    ready: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Queue> {
        self.queue.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Closes the queue once the last [`Handle`] is gone.
struct Owner(Arc<Shared>);

impl Drop for Owner {
    fn drop(&mut self) {
        self.0.lock().closed = true;
        self.0.ready.notify_all();
    }
}

#[derive(Clone)]
pub struct Handle(Arc<Owner>);

pub fn spawn(dirs: Vec<PathBuf>) -> Result<Handle, Error> {
    let shared = Arc::new(Shared { queue: Mutex::default(), ready: Condvar::new() });
    let theirs = shared.clone();
    let (tx, rx) = mpsc::channel();
    std::thread::Builder::new()
        .name("pdf-engine".into())
        .spawn(move || {
            let mut state = match State::new(&dirs) {
                Ok(state) => {
                    let _ = tx.send(Ok(()));
                    state
                }
                Err(e) => {
                    let _ = tx.send(Err(e));
                    return;
                }
            };
            while let Some(job) = next(&theirs) {
                // A panic in one job must not take every open document with it.
                let _ = catch_unwind(AssertUnwindSafe(|| job(&mut state)));
            }
        })
        .map_err(|e| Error::Library(e.to_string()))?;
    rx.recv().map_err(|_| Error::Stopped)??;
    Ok(Handle(Arc::new(Owner(shared))))
}

fn next(shared: &Shared) -> Option<Job> {
    let mut queue = shared.lock();
    loop {
        if let Some(job) = queue.commands.pop_front().or_else(|| queue.renders.pop_back()) {
            return Some(job);
        }
        if queue.closed {
            return None;
        }
        queue = shared.ready.wait(queue).unwrap_or_else(|e| e.into_inner());
    }
}

impl Handle {
    pub fn run<T: Send + 'static>(
        &self, f: impl FnOnce(&mut State) -> Result<T, Error> + Send + 'static,
    ) -> Result<T, Error> {
        let (job, reply) = package(f);
        self.0 .0.lock().commands.push_back(job);
        self.0 .0.ready.notify_one();
        reply.recv().map_err(|_| Error::Stopped)?
    }

    pub fn render<T: Send + 'static>(
        &self, f: impl FnOnce(&mut State) -> Result<T, Error> + Send + 'static,
    ) -> Result<T, Error> {
        let (job, reply) = package(f);
        {
            let mut queue = self.0 .0.lock();
            queue.renders.push_back(job);
            if queue.renders.len() > MAX_RENDERS {
                queue.renders.pop_front();
            }
        }
        self.0 .0.ready.notify_one();
        reply.recv().map_err(|_| Error::Superseded)?
    }
}

fn package<T: Send + 'static>(
    f: impl FnOnce(&mut State) -> Result<T, Error> + Send + 'static,
) -> (Job, mpsc::Receiver<Result<T, Error>>) {
    let (tx, rx) = mpsc::channel();
    (
        Box::new(move |state| {
            let _ = tx.send(f(state));
        }),
        rx,
    )
}
