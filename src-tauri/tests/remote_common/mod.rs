//! 远程工作区测试底座:进程内 SSH + SFTP 服务端与虚拟文件系统。
//!
//! 由远程集成测试以 `mod remote_common;` 引入:
//! - `fixture()`:小型固定树,用于功能断言;
//! - `synthetic_tree()`:大合成树,用于轮询/扫描的预算测量;
//! - `connect()`:建立 SSH 连接并打开 SFTP 会话,可选注入单向 RTT 延迟;
//! - `with_server()`:启动环回服务端并在测试结束时优雅关闭。

#![allow(dead_code)]

use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::io;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::task::{Context, Poll};
use std::time::Duration;

use russh::keys::PrivateKey;
use russh::server::{Auth, Msg, Server as _, Session, VerifiedPublicKey};
use russh::{Channel, ChannelId};
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::{
    Attrs, Data, File, FileAttributes, Handle, Name, OpenFlags, SftpHandle, SftpString, Status,
    StatusCode,
};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::sync::Mutex;

/// 仅用于环回测试的 Ed25519 主机私钥(测试夹具,不对应任何真实访问权限)。
pub const TEST_HOST_KEY: &str = r"-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACBAn58YTQrSXTvr4P1ZhGyTmsoCmtsgnHXWcHMMKCspHgAAAKDtF2vV7Rdr
1QAAAAtzc2gtZWQyNTUxOQAAACBAn58YTQrSXTvr4P1ZhGyTmsoCmtsgnHXWcHMMKCspHg
AAAEAv7IecO81Cz5moe+cF1q+7k8ChKcYwdx19JJyCI1usoUCfnxhNCtJdO+vg/VmEbJOa
ygKa2yCcddZwcwwoKykeAAAAHUFkbWluaXN0cmF0b3JAREVTS1RPUC1IMUZCN01C
-----END OPENSSH PRIVATE KEY-----
";

#[derive(Clone)]
pub struct Entry {
    pub name: String,
    pub is_dir: bool,
    pub mtime: u32,
    pub size: u64,
}

#[derive(Clone, Copy)]
pub struct Meta {
    pub is_dir: bool,
    pub mtime: u32,
    pub size: u64,
}

/// 虚拟文件系统:目录子条目 + 路径元数据(供 lstat 使用)。
///
/// 句柄可廉价克隆并共享:服务端与测试同时持有,测试可在连接存活期间
/// 增删文件,驱动轮询/重连场景。
#[derive(Clone, Default)]
pub struct VirtualFs {
    inner: Arc<std::sync::RwLock<VirtualFsInner>>,
}

#[derive(Default)]
struct VirtualFsInner {
    children: HashMap<String, Vec<Entry>>,
    meta: HashMap<String, Meta>,
    files: HashMap<String, Vec<u8>>,
    symlinks: HashSet<String>,
    denied: HashSet<String>,
}

/// 目录条目、路径元数据与文件内容的快照。
pub type VirtualFsSnapshot = (
    HashMap<String, Vec<Entry>>,
    HashMap<String, Meta>,
    HashMap<String, Vec<u8>>,
);

fn split_parent(path: &str) -> (String, String) {
    match path.rfind('/') {
        Some(0) => ("/".to_string(), path[1..].to_string()),
        Some(index) => (path[..index].to_string(), path[index + 1..].to_string()),
        None => ("/".to_string(), path.to_string()),
    }
}

fn upsert_child(
    children: &mut HashMap<String, Vec<Entry>>,
    parent: &str,
    name: &str,
    is_dir: bool,
    mtime: u32,
    size: u64,
) {
    let list = children.entry(parent.to_string()).or_default();
    match list.iter_mut().find(|entry| entry.name == name) {
        Some(entry) => {
            entry.is_dir = is_dir;
            entry.mtime = mtime;
            entry.size = size;
        }
        None => list.push(Entry {
            name: name.to_string(),
            is_dir,
            mtime,
            size,
        }),
    }
}

/// 同步目录自身的元数据与父目录列举中的条目(真实文件系统语义)。
fn set_dir_mtime(inner: &mut VirtualFsInner, path: &str, mtime: u32) {
    if let Some(meta) = inner.meta.get_mut(path) {
        meta.mtime = mtime;
    }
    if path == "/" {
        return;
    }
    let (parent, name) = split_parent(path);
    if let Some(list) = inner.children.get_mut(&parent)
        && let Some(entry) = list.iter_mut().find(|entry| entry.name == name)
    {
        entry.mtime = mtime;
    }
}

impl VirtualFs {
    fn from_inner(inner: VirtualFsInner) -> Self {
        Self {
            inner: Arc::new(std::sync::RwLock::new(inner)),
        }
    }

    pub fn children(&self, path: &str) -> Option<Vec<Entry>> {
        self.inner
            .read()
            .expect("fs lock")
            .children
            .get(path)
            .cloned()
    }

    pub fn meta(&self, path: &str) -> Option<Meta> {
        self.inner.read().expect("fs lock").meta.get(path).copied()
    }

    pub fn is_symlink(&self, path: &str) -> bool {
        self.inner.read().expect("fs lock").symlinks.contains(path)
    }

    pub fn file(&self, path: &str) -> Option<Vec<u8>> {
        self.inner.read().expect("fs lock").files.get(path).cloned()
    }

    pub fn is_denied(&self, path: &str) -> bool {
        self.inner.read().expect("fs lock").denied.contains(path)
    }

    /// 全部目录路径(含根 `/`),升序。
    /// 全量快照(夹具扩展用)。
    pub fn snapshot(&self) -> VirtualFsSnapshot {
        let inner = self.inner.read().expect("fs lock");
        (
            inner.children.clone(),
            inner.meta.clone(),
            inner.files.clone(),
        )
    }

    pub fn dir_paths(&self) -> Vec<String> {
        let inner = self.inner.read().expect("fs lock");
        let mut paths: Vec<String> = inner
            .children
            .keys()
            .filter(|path| inner.meta.get(*path).is_some_and(|meta| meta.is_dir))
            .cloned()
            .collect();
        paths.sort();
        paths
    }

    /// 新建/覆盖文件:父目录 mtime 同步刷新。
    pub fn create_file(&self, path: &str, content: &[u8], mtime: u32) {
        let mut inner = self.inner.write().expect("fs lock");
        let (parent, name) = split_parent(path);
        let size = content.len() as u64;
        upsert_child(&mut inner.children, &parent, &name, false, mtime, size);
        inner.meta.insert(
            path.to_string(),
            Meta {
                is_dir: false,
                mtime,
                size,
            },
        );
        inner.files.insert(path.to_string(), content.to_vec());
        set_dir_mtime(&mut inner, &parent, mtime);
    }

    /// 修改文件内容:只刷新文件元数据,不触碰目录 mtime。
    pub fn write_file(&self, path: &str, content: &[u8], mtime: u32) {
        let mut inner = self.inner.write().expect("fs lock");
        let size = content.len() as u64;
        inner.meta.insert(
            path.to_string(),
            Meta {
                is_dir: false,
                mtime,
                size,
            },
        );
        inner.files.insert(path.to_string(), content.to_vec());
        let (parent, name) = split_parent(path);
        if let Some(list) = inner.children.get_mut(&parent)
            && let Some(entry) = list.iter_mut().find(|entry| entry.name == name)
        {
            entry.mtime = mtime;
            entry.size = size;
        }
    }

    /// 新建目录:父目录 mtime 同步刷新。
    pub fn create_dir(&self, path: &str, mtime: u32) {
        let mut inner = self.inner.write().expect("fs lock");
        let (parent, name) = split_parent(path);
        inner.children.entry(path.to_string()).or_default();
        inner.meta.insert(
            path.to_string(),
            Meta {
                is_dir: true,
                mtime,
                size: 0,
            },
        );
        upsert_child(&mut inner.children, &parent, &name, true, mtime, 0);
        set_dir_mtime(&mut inner, &parent, mtime);
    }

    /// 删除文件或目录子树:父目录 mtime 刷新为给定值。
    pub fn remove(&self, path: &str, mtime: u32) {
        if path == "/" {
            return;
        }
        let mut inner = self.inner.write().expect("fs lock");
        let prefix = format!("{path}/");
        inner
            .children
            .retain(|key, _| key != path && !key.starts_with(&prefix));
        inner
            .meta
            .retain(|key, _| key != path && !key.starts_with(&prefix));
        inner
            .files
            .retain(|key, _| key != path && !key.starts_with(&prefix));
        inner
            .symlinks
            .retain(|key| key != path && !key.starts_with(&prefix));
        inner
            .denied
            .retain(|key| key != path && !key.starts_with(&prefix));
        let (parent, name) = split_parent(path);
        if let Some(list) = inner.children.get_mut(&parent) {
            list.retain(|entry| entry.name != name);
        }
        set_dir_mtime(&mut inner, &parent, mtime);
    }
}

/// 小型固定树:`/` 含 `.hidden`、`docs` 两个目录与 `README.md` 文件。
pub fn fixture() -> VirtualFs {
    let mut children: HashMap<String, Vec<Entry>> = HashMap::new();
    let mut meta: HashMap<String, Meta> = HashMap::new();
    children.insert(
        "/".to_string(),
        vec![
            Entry {
                name: ".hidden".to_string(),
                is_dir: true,
                mtime: 10,
                size: 0,
            },
            Entry {
                name: "README.md".to_string(),
                is_dir: false,
                mtime: 11,
                size: 9,
            },
            Entry {
                name: "docs".to_string(),
                is_dir: true,
                mtime: 12,
                size: 0,
            },
        ],
    );
    children.insert(
        "/docs".to_string(),
        vec![
            Entry {
                name: "guide.md".to_string(),
                is_dir: false,
                mtime: 20,
                size: 8,
            },
            Entry {
                name: "spec.yml".to_string(),
                is_dir: false,
                mtime: 21,
                size: 5,
            },
        ],
    );
    children.insert(
        "/.hidden".to_string(),
        vec![Entry {
            name: "secret.md".to_string(),
            is_dir: false,
            mtime: 30,
            size: 6,
        }],
    );
    meta.insert(
        "/".to_string(),
        Meta {
            is_dir: true,
            mtime: 1,
            size: 0,
        },
    );
    meta.insert(
        "/docs".to_string(),
        Meta {
            is_dir: true,
            mtime: 12,
            size: 0,
        },
    );
    meta.insert(
        "/.hidden".to_string(),
        Meta {
            is_dir: true,
            mtime: 30,
            size: 0,
        },
    );
    meta.insert(
        "/README.md".to_string(),
        Meta {
            is_dir: false,
            mtime: 11,
            size: 9,
        },
    );
    meta.insert(
        "/docs/guide.md".to_string(),
        Meta {
            is_dir: false,
            mtime: 20,
            size: 8,
        },
    );
    meta.insert(
        "/docs/spec.yml".to_string(),
        Meta {
            is_dir: false,
            mtime: 21,
            size: 5,
        },
    );
    meta.insert(
        "/.hidden/secret.md".to_string(),
        Meta {
            is_dir: false,
            mtime: 30,
            size: 6,
        },
    );
    let mut files: HashMap<String, Vec<u8>> = HashMap::new();
    files.insert(
        "/README.md".to_string(),
        b"# readme
"
        .to_vec(),
    );
    files.insert(
        "/docs/guide.md".to_string(),
        b"# guide
"
        .to_vec(),
    );
    files.insert(
        "/docs/spec.yml".to_string(),
        b"a: 1
"
        .to_vec(),
    );
    files.insert("/.hidden/secret.md".to_string(), b"hidden".to_vec());
    VirtualFs::from_inner(VirtualFsInner {
        children,
        meta,
        files,
        symlinks: HashSet::new(),
        denied: HashSet::new(),
    })
}

/// 合成树:`/d0000` 起的扁平目录,文件均摊到各目录。
pub fn synthetic_tree(dir_count: usize, file_count: usize) -> VirtualFs {
    let mut children: HashMap<String, Vec<Entry>> = HashMap::new();
    let mut meta: HashMap<String, Meta> = HashMap::new();
    let subdirs = dir_count.saturating_sub(1);
    let mut root_entries = Vec::with_capacity(subdirs);

    for i in 0..subdirs {
        let name = format!("d{i:04}");
        let path = format!("/{name}");
        let mtime = 1000 + i as u32;
        root_entries.push(Entry {
            name,
            is_dir: true,
            mtime,
            size: 0,
        });
        children.insert(path.clone(), Vec::new());
        meta.insert(
            path,
            Meta {
                is_dir: true,
                mtime,
                size: 0,
            },
        );
    }

    for f in 0..file_count {
        if subdirs == 0 {
            break;
        }
        let dir = format!("/d{:04}", f % subdirs);
        let name = format!("f{f:05}.md");
        let mtime = 1000 + f as u32;
        children.entry(dir.clone()).or_default().push(Entry {
            name: name.clone(),
            is_dir: false,
            mtime,
            size: 16,
        });
        meta.insert(
            format!("{dir}/{name}"),
            Meta {
                is_dir: false,
                mtime,
                size: 16,
            },
        );
    }

    children.insert("/".to_string(), root_entries);
    meta.insert(
        "/".to_string(),
        Meta {
            is_dir: true,
            mtime: 999,
            size: 0,
        },
    );
    VirtualFs::from_inner(VirtualFsInner {
        children,
        meta,
        files: HashMap::new(),
        symlinks: HashSet::new(),
        denied: HashSet::new(),
    })
}

/// 扫描语义夹具:含排除目录、符号链接与权限拒绝目录。
pub fn fixture_extended() -> VirtualFs {
    let fs = fixture();
    let (mut children, mut meta, mut files) = fs.snapshot();
    let mut symlinks = HashSet::new();
    let mut denied = HashSet::new();

    children.get_mut("/").expect("root listing").extend([
        Entry {
            name: "node_modules".to_string(),
            is_dir: true,
            mtime: 40,
            size: 0,
        },
        Entry {
            name: "linkdir".to_string(),
            is_dir: true,
            mtime: 41,
            size: 0,
        },
        Entry {
            name: "linkfile.md".to_string(),
            is_dir: false,
            mtime: 42,
            size: 4,
        },
        Entry {
            name: "restricted".to_string(),
            is_dir: true,
            mtime: 43,
            size: 0,
        },
    ]);
    children.insert(
        "/node_modules".to_string(),
        vec![Entry {
            name: "ignored.md".to_string(),
            is_dir: false,
            mtime: 44,
            size: 8,
        }],
    );
    children.insert(
        "/linkdir".to_string(),
        vec![Entry {
            name: "through.md".to_string(),
            is_dir: false,
            mtime: 45,
            size: 8,
        }],
    );
    children.insert("/restricted".to_string(), Vec::new());

    for (path, is_dir, mtime, size) in [
        ("/node_modules", true, 40, 0),
        ("/linkdir", true, 41, 0),
        ("/linkfile.md", false, 42, 4),
        ("/restricted", true, 43, 0),
        ("/node_modules/ignored.md", false, 44, 8),
        ("/linkdir/through.md", false, 45, 8),
    ] {
        meta.insert(
            path.to_string(),
            Meta {
                is_dir,
                mtime,
                size,
            },
        );
    }
    symlinks.insert("/linkdir".to_string());
    symlinks.insert("/linkfile.md".to_string());
    symlinks.insert("/link.png".to_string());
    denied.insert("/restricted".to_string());

    files.insert("/logo.png".to_string(), b"PNGDATA".to_vec());
    meta.insert(
        "/logo.png".to_string(),
        Meta {
            is_dir: false,
            mtime: 46,
            size: 7,
        },
    );
    meta.insert(
        "/link.png".to_string(),
        Meta {
            is_dir: false,
            mtime: 47,
            size: 7,
        },
    );

    VirtualFs::from_inner(VirtualFsInner {
        children,
        meta,
        files,
        symlinks,
        denied,
    })
}

fn attrs_for(is_dir: bool, mtime: u32, size: u64, symlink: bool) -> FileAttributes {
    let mut attrs = FileAttributes::default();
    if symlink {
        attrs.set_symlink(true);
    } else if is_dir {
        attrs.set_dir(true);
    } else {
        attrs.set_regular(true);
        attrs.size = Some(size);
    }
    attrs.mtime = Some(mtime);
    attrs
}

struct TestSshServer {
    fs: VirtualFs,
    active: Arc<AtomicUsize>,
}

impl russh::server::Server for TestSshServer {
    type Handler = SshSession;

    fn new_client(&mut self, _peer: Option<SocketAddr>) -> Self::Handler {
        self.active.fetch_add(1, Ordering::SeqCst);
        SshSession {
            channels: Arc::new(Mutex::new(HashMap::new())),
            fs: self.fs.clone(),
            active: Arc::clone(&self.active),
        }
    }
}

struct SshSession {
    channels: Arc<Mutex<HashMap<ChannelId, Channel<Msg>>>>,
    fs: VirtualFs,
    active: Arc<AtomicUsize>,
}

impl Drop for SshSession {
    fn drop(&mut self) {
        self.active.fetch_sub(1, Ordering::SeqCst);
    }
}

impl russh::server::Handler for SshSession {
    type Error = russh::Error;

    async fn auth_password(&mut self, user: &str, password: &str) -> Result<Auth, Self::Error> {
        if user == "tester" && password == "secret" {
            Ok(Auth::Accept)
        } else {
            Ok(Auth::reject())
        }
    }

    async fn auth_publickey(
        &mut self,
        _user: &str,
        _key: VerifiedPublicKey<'_>,
    ) -> Result<Auth, Self::Error> {
        Ok(Auth::Accept)
    }

    async fn channel_open_session(
        &mut self,
        channel: Channel<Msg>,
        reply: russh::server::ChannelOpenHandle,
        _session: &mut Session,
    ) -> Result<(), Self::Error> {
        self.channels.lock().await.insert(channel.id(), channel);
        reply.accept().await;
        Ok(())
    }

    async fn subsystem_request(
        &mut self,
        channel_id: ChannelId,
        name: &str,
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        if name != "sftp" {
            session.channel_failure(channel_id)?;
            return Ok(());
        }
        let Some(channel) = self.channels.lock().await.remove(&channel_id) else {
            session.channel_failure(channel_id)?;
            return Ok(());
        };
        session.channel_success(channel_id)?;
        russh_sftp::server::run(channel.into_stream(), SftpHandler::new(self.fs.clone())).await;
        Ok(())
    }
}

struct SftpHandler {
    fs: VirtualFs,
    /// handle -> 是否已发送过该目录的全部条目(下一轮 readdir 以 EOF 结束)。
    served: HashMap<String, bool>,
}

impl SftpHandler {
    fn new(fs: VirtualFs) -> Self {
        Self {
            fs,
            served: HashMap::new(),
        }
    }
}

impl russh_sftp::server::Handler for SftpHandler {
    type Error = StatusCode;

    fn unimplemented(&self) -> Self::Error {
        StatusCode::OpUnsupported
    }

    async fn opendir(&mut self, id: u32, path: SftpString) -> Result<Handle, Self::Error> {
        if self.fs.is_denied(&path) {
            return Err(StatusCode::PermissionDenied);
        }
        if self.fs.children(&path).is_none() {
            return Err(StatusCode::NoSuchFile);
        }
        let key = format!("dir:{path}");
        self.served.insert(key.clone(), false);
        Ok(Handle {
            id,
            handle: SftpHandle::from(key),
        })
    }

    async fn readdir(&mut self, id: u32, handle: SftpHandle) -> Result<Name, Self::Error> {
        let key = String::from_utf8(handle.into_bytes()).map_err(|_| StatusCode::BadMessage)?;
        let path = key.strip_prefix("dir:").ok_or(StatusCode::Failure)?;
        let children = self.fs.children(path).ok_or(StatusCode::NoSuchFile)?;
        let served = self.served.get_mut(&key).ok_or(StatusCode::Failure)?;
        if *served {
            return Err(StatusCode::Eof);
        }
        *served = true;
        let files = children
            .into_iter()
            .map(|entry| {
                let child = if path == "/" {
                    format!("/{}", entry.name)
                } else {
                    format!("{path}/{}", entry.name)
                };
                File::new(
                    entry.name,
                    attrs_for(
                        entry.is_dir,
                        entry.mtime,
                        entry.size,
                        self.fs.is_symlink(&child),
                    ),
                )
            })
            .collect();
        Ok(Name { id, files })
    }

    async fn lstat(&mut self, id: u32, path: SftpString) -> Result<Attrs, Self::Error> {
        let meta = self.fs.meta(&path).ok_or(StatusCode::NoSuchFile)?;
        Ok(Attrs {
            id,
            attrs: attrs_for(
                meta.is_dir,
                meta.mtime,
                meta.size,
                self.fs.is_symlink(&path),
            ),
        })
    }

    async fn open(
        &mut self,
        id: u32,
        filename: SftpString,
        _pflags: OpenFlags,
        _attrs: FileAttributes,
    ) -> Result<Handle, Self::Error> {
        if self.fs.file(&filename).is_none() {
            return Err(StatusCode::NoSuchFile);
        }
        Ok(Handle {
            id,
            handle: SftpHandle::from(format!("file:{filename}")),
        })
    }

    async fn read(
        &mut self,
        id: u32,
        handle: SftpHandle,
        offset: u64,
        len: u32,
    ) -> Result<Data, Self::Error> {
        let key = String::from_utf8(handle.into_bytes()).map_err(|_| StatusCode::BadMessage)?;
        let path = key.strip_prefix("file:").ok_or(StatusCode::Failure)?;
        let bytes = self.fs.file(path).ok_or(StatusCode::NoSuchFile)?;
        let start = offset as usize;
        if start >= bytes.len() {
            return Err(StatusCode::Eof);
        }
        let end = (start + len as usize).min(bytes.len());
        Ok(Data {
            id,
            data: bytes[start..end].to_vec(),
        })
    }

    async fn close(&mut self, id: u32, handle: SftpHandle) -> Result<Status, Self::Error> {
        if let Ok(key) = String::from_utf8(handle.into_bytes()) {
            self.served.remove(&key);
        }
        Ok(Status {
            id,
            status_code: StatusCode::Ok,
            error_message: "ok".to_string(),
            language_tag: "en-US".to_string(),
        })
    }

    async fn realpath(&mut self, id: u32, path: SftpString) -> Result<Name, Self::Error> {
        let normalized = if path == "." || path.is_empty() {
            "/".to_string()
        } else {
            path
        };
        Ok(Name {
            id,
            files: vec![File::dummy(normalized)],
        })
    }
}

pub struct ClientHandler;

impl russh::client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        _server_key: &russh::keys::PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        Ok(true)
    }
}

/// 单向 RTT 模拟:读方向的每个数据批次延迟 `rtt`;写方向直通。
/// 近似"请求即时送达、响应经历一次往返"的链路(RTT 计入响应延迟)。
pub struct RttStream<S> {
    inner: S,
    rtt: Duration,
    pending: Vec<u8>,
    deliver_at: Option<tokio::time::Instant>,
}

impl<S> RttStream<S> {
    pub fn new(inner: S, rtt: Duration) -> Self {
        Self {
            inner,
            rtt,
            pending: Vec::new(),
            deliver_at: None,
        }
    }

    fn schedule_wake(cx: &mut Context<'_>, wait: Duration) {
        let waker = cx.waker().clone();
        tokio::spawn(async move {
            tokio::time::sleep(wait).await;
            waker.wake();
        });
    }
}

impl<S: AsyncRead + Unpin> AsyncRead for RttStream<S> {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        loop {
            // 已到期的批次优先交付。
            if let Some(at) = this.deliver_at {
                let now = tokio::time::Instant::now();
                if now >= at {
                    let n = buf.remaining().min(this.pending.len());
                    buf.put_slice(&this.pending[..n]);
                    this.pending.drain(..n);
                    if this.pending.is_empty() {
                        this.deliver_at = None;
                    }
                    return Poll::Ready(Ok(()));
                }
                Self::schedule_wake(cx, at.saturating_duration_since(now));
                return Poll::Pending;
            }

            // 把套接字当前已到达的数据一次性排空成一批,整批延迟一个 RTT,
            // 以模拟"响应在同一往返窗口内批量到达"的真实链路,而不是对
            // 每个 TCP 分片各罚一次延迟。
            let mut drained = false;
            let mut eof = false;
            loop {
                let mut tmp = [0u8; 16384];
                let mut tmp_buf = ReadBuf::new(&mut tmp);
                match Pin::new(&mut this.inner).poll_read(cx, &mut tmp_buf) {
                    Poll::Ready(Ok(())) if tmp_buf.filled().is_empty() => {
                        eof = true;
                        break;
                    }
                    Poll::Ready(Ok(())) => {
                        this.pending.extend_from_slice(tmp_buf.filled());
                        drained = true;
                    }
                    Poll::Ready(Err(error)) => return Poll::Ready(Err(error)),
                    Poll::Pending => break,
                }
            }

            if drained {
                this.deliver_at = Some(tokio::time::Instant::now() + this.rtt);
                Self::schedule_wake(cx, this.rtt);
                continue;
            }
            return if eof {
                Poll::Ready(Ok(()))
            } else {
                Poll::Pending
            };
        }
    }
}

impl<S: AsyncWrite + Unpin> AsyncWrite for RttStream<S> {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.get_mut().inner).poll_write(cx, buf)
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.get_mut().inner).poll_flush(cx)
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.get_mut().inner).poll_shutdown(cx)
    }
}

/// 连接并按需注入 RTT;返回的 SSH 会话句柄必须与 SFTP 会话一同保持存活。
pub async fn connect(
    addr: SocketAddr,
    rtt: Option<Duration>,
) -> (russh::client::Handle<ClientHandler>, SftpSession) {
    let config = Arc::new(russh::client::Config::default());
    let mut session = match rtt {
        Some(rtt) => {
            let stream = tokio::net::TcpStream::connect(addr)
                .await
                .expect("tcp connect");
            russh::client::connect_stream(config, RttStream::new(stream, rtt), ClientHandler)
                .await
                .expect("ssh connect")
        }
        None => russh::client::connect(config, addr, ClientHandler)
            .await
            .expect("ssh connect"),
    };

    let auth = session
        .authenticate_password("tester", "secret")
        .await
        .expect("password auth");
    assert!(auth.success(), "password auth accepted");

    let channel = session
        .channel_open_session()
        .await
        .expect("open session channel");
    channel
        .request_subsystem(true, "sftp")
        .await
        .expect("request sftp subsystem");
    let sftp = SftpSession::new(channel.into_stream())
        .await
        .expect("SFTP handshake");
    (session, sftp)
}

/// 在环回地址启动服务端,执行 `client`,随后优雅关闭并返回客户端结果与服务端结果。
pub async fn with_server<T, F, Fut>(fs: VirtualFs, client: F) -> (T, io::Result<()>)
where
    F: FnOnce(SocketAddr) -> Fut,
    Fut: Future<Output = T>,
{
    with_server_counted(fs, move |addr, _active| client(addr)).await
}

/// 同 [`with_server_counted`],并把服务端关闭句柄交给客户端闭包,
/// 用于模拟"扫描/读取中服务端断开"。
pub async fn with_server_control<T, F, Fut>(fs: VirtualFs, client: F) -> (T, io::Result<()>)
where
    F: FnOnce(SocketAddr, Arc<AtomicUsize>, russh::server::RunningServerHandle) -> Fut + Send,
    Fut: Future<Output = T>,
{
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .expect("bind loopback");
    let addr = listener.local_addr().expect("local addr");
    let active = Arc::new(AtomicUsize::new(0));

    let config = Arc::new(russh::server::Config {
        keys: vec![PrivateKey::from_openssh(TEST_HOST_KEY).expect("parse test host key")],
        auth_rejection_time: Duration::from_millis(0),
        auth_rejection_time_initial: Some(Duration::from_millis(0)),
        ..Default::default()
    });

    let mut server = TestSshServer {
        fs,
        active: Arc::clone(&active),
    };
    let running = server.run_on_socket(config, &listener);
    let client_handle = running.handle();
    let shutdown = running.handle();

    let client_fut = async move {
        let out = client(addr, active, client_handle).await;
        shutdown.shutdown("test finished".to_string());
        out
    };

    let (out, server_result) = tokio::join!(client_fut, running);
    (out, server_result)
}

/// 同 [`with_server`],但把服务端任务的中止句柄交给客户端闭包:
/// 调用 `abort()` 立即取消服务端并释放监听端口(模拟服务器彻底下线)。
pub async fn with_server_abort<T, F, Fut>(fs: VirtualFs, client: F) -> (T, io::Result<()>)
where
    F: FnOnce(SocketAddr, Arc<AtomicUsize>, tokio::task::AbortHandle) -> Fut,
    Fut: Future<Output = T>,
{
    let probe = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .expect("bind probe");
    let addr = probe.local_addr().expect("probe addr");
    drop(probe);
    let active = Arc::new(AtomicUsize::new(0));
    let server_active = Arc::clone(&active);
    let config = Arc::new(russh::server::Config {
        keys: vec![PrivateKey::from_openssh(TEST_HOST_KEY).expect("parse test host key")],
        auth_rejection_time: Duration::from_millis(0),
        auth_rejection_time_initial: Some(Duration::from_millis(0)),
        ..Default::default()
    });
    let join = tokio::spawn(async move {
        let mut server = TestSshServer {
            fs,
            active: server_active,
        };
        server.run_on_address(config, addr).await
    });
    let abort = join.abort_handle();
    let client_fut = client(addr, active, abort);
    let server_done = async move {
        match join.await {
            Ok(result) => result,
            Err(error) if error.is_cancelled() => Ok(()),
            Err(error) => Err(io::Error::other(error)),
        }
    };
    tokio::join!(client_fut, server_done)
}

/// 同 [`with_server`],并把服务端活动会话计数交给客户端闭包,
/// 用于断言"关闭/切换后连接确实断开"。
pub async fn with_server_counted<T, F, Fut>(fs: VirtualFs, client: F) -> (T, io::Result<()>)
where
    F: FnOnce(SocketAddr, Arc<AtomicUsize>) -> Fut,
    Fut: Future<Output = T>,
{
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .expect("bind loopback");
    let addr = listener.local_addr().expect("local addr");
    let active = Arc::new(AtomicUsize::new(0));

    let config = Arc::new(russh::server::Config {
        keys: vec![PrivateKey::from_openssh(TEST_HOST_KEY).expect("parse test host key")],
        auth_rejection_time: Duration::from_millis(0),
        auth_rejection_time_initial: Some(Duration::from_millis(0)),
        ..Default::default()
    });

    let mut server = TestSshServer {
        fs,
        active: Arc::clone(&active),
    };
    let running = server.run_on_socket(config, &listener);
    let shutdown = running.handle();

    let client_fut = async move {
        let out = client(addr, active).await;
        shutdown.shutdown("test finished".to_string());
        out
    };

    let (out, server_result) = tokio::join!(client_fut, running);
    (out, server_result)
}
use osmr_lib::persistence::{ConnectionAuth, ConnectionEntry, PersistenceStore};
use osmr_lib::security::secrets::{Credentials, SecretBackend};
use osmr_lib::state::AppState;

/// 内存版凭据后端(测试不触碰系统凭据管理器)。
#[derive(Clone, Default)]
pub struct MemoryBackend {
    entries: Arc<std::sync::Mutex<HashMap<String, String>>>,
}

impl SecretBackend for MemoryBackend {
    fn set(&self, key: &str, secret: &str) -> Result<(), String> {
        self.entries
            .lock()
            .expect("memory backend")
            .insert(key.to_string(), secret.to_string());
        Ok(())
    }

    fn get(&self, key: &str) -> Result<Option<String>, String> {
        Ok(self
            .entries
            .lock()
            .expect("memory backend")
            .get(key)
            .cloned())
    }

    fn delete(&self, key: &str) -> Result<(), String> {
        self.entries.lock().expect("memory backend").remove(key);
        Ok(())
    }
}

/// 使用内存凭据的测试状态。
pub fn test_state() -> AppState {
    AppState {
        credentials: Credentials::with_backend(Box::new(MemoryBackend::default())),
        ..AppState::default()
    }
}

/// 向测试存储登记一个指向环回服务器的密码连接,并写入会话凭据。
pub fn seed_connection(store: &PersistenceStore, state: &AppState, port: u16) -> String {
    static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
    let id = format!("test-conn-{}", NEXT_ID.fetch_add(1, Ordering::SeqCst));
    store
        .insert_connection(ConnectionEntry {
            id: id.clone(),
            host: "127.0.0.1".into(),
            port,
            user: "tester".into(),
            name: None,
            auth: ConnectionAuth::Password,
            key_path: None,
            host_key_fingerprint: None,
        })
        .expect("seed connection");
    state.credentials.store(&id, "secret");
    id
}
