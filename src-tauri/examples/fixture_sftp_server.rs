//! 开发用只读 SFTP 测试服务器(不随应用发布)。
//!
//! 把一个真实目录以 SFTP 暴露给本机,供远程工作区的端到端验收使用:
//!
//! ```text
//! cargo run --example fixture_sftp_server -- 127.0.0.1:2222 D:\path\to\workspace
//! ```
//!
//! 账号固定为 `tester` / `secret`;在应用中选择「打开远程文件夹」,
//! 连接 127.0.0.1:2222,远程路径填 `/`。服务只读,不会修改被服务目录。

use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::UNIX_EPOCH;

use russh::keys::PrivateKey;
use russh::server::{Auth, Msg, Server as _, Session, VerifiedPublicKey};
use russh::{Channel, ChannelId};
use russh_sftp::protocol::{
    Attrs, Data, File, FileAttributes, Handle, Name, OpenFlags, SftpHandle, SftpString, Status,
    StatusCode,
};
use tokio::sync::Mutex;

/// 仅供本机验收的固定主机私钥(与集成测试使用同一测试夹具)。
const TEST_HOST_KEY: &str = r"-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACBAn58YTQrSXTvr4P1ZhGyTmsoCmtsgnHXWcHMMKCspHgAAAKDtF2vV7Rdr
1QAAAAtzc2gtZWQyNTUxOQAAACBAn58YTQrSXTvr4P1ZhGyTmsoCmtsgnHXWcHMMKCspHg
AAAEAv7IecO81Cz5moe+cF1q+7k8ChKcYwdx19JJyCI1usoUCfnxhNCtJdO+vg/VmEbJOa
ygKa2yCcddZwcwwoKykeAAAAHUFkbWluaXN0cmF0b3JAREVTS1RPUC1IMUZCN01C
-----END OPENSSH PRIVATE KEY-----
";

struct FixtureServer {
    root: PathBuf,
}

impl russh::server::Server for FixtureServer {
    type Handler = SshSession;

    fn new_client(&mut self, _peer: Option<SocketAddr>) -> Self::Handler {
        SshSession {
            root: self.root.clone(),
            channels: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

struct SshSession {
    root: PathBuf,
    channels: Arc<Mutex<HashMap<ChannelId, Channel<Msg>>>>,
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
        // 本机验收服务器:公钥一律接受,便于使用现有密钥登录。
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
        russh_sftp::server::run(channel.into_stream(), SftpHandler::new(self.root.clone())).await;
        Ok(())
    }
}

struct DirHandle {
    entries: std::vec::IntoIter<File>,
}

struct SftpHandler {
    root: PathBuf,
    dirs: HashMap<String, DirHandle>,
    files: HashMap<String, Vec<u8>>,
}

impl SftpHandler {
    fn new(root: PathBuf) -> Self {
        Self {
            root,
            dirs: HashMap::new(),
            files: HashMap::new(),
        }
    }

    /// SFTP 绝对路径 → 本机路径(拒绝 `..`、盘符与控制字符)。
    fn resolve(&self, path: &str) -> Option<PathBuf> {
        if !path.starts_with('/') {
            return None;
        }
        let mut target = self.root.clone();
        for part in path.trim_start_matches('/').split('/') {
            match part {
                "" | "." => {}
                ".." => return None,
                name if name.contains(':') || name.chars().any(char::is_control) => return None,
                name => target.push(name),
            }
        }
        Some(target)
    }
}

fn attrs_for(meta: &std::fs::Metadata) -> FileAttributes {
    let mut attrs = FileAttributes::default();
    if meta.file_type().is_symlink() {
        attrs.set_symlink(true);
    } else if meta.is_dir() {
        attrs.set_dir(true);
    } else {
        attrs.set_regular(true);
        attrs.size = Some(meta.len());
    }
    attrs.mtime = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs() as u32);
    attrs
}

impl russh_sftp::server::Handler for SftpHandler {
    type Error = StatusCode;

    fn unimplemented(&self) -> Self::Error {
        StatusCode::OpUnsupported
    }

    async fn opendir(&mut self, id: u32, path: SftpString) -> Result<Handle, Self::Error> {
        let target = self.resolve(&path).ok_or(StatusCode::NoSuchFile)?;
        let meta = std::fs::symlink_metadata(&target).map_err(|_| StatusCode::NoSuchFile)?;
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return Err(StatusCode::NoSuchFile);
        }
        let mut files = Vec::new();
        for entry in std::fs::read_dir(&target).map_err(|_| StatusCode::Failure)? {
            let Ok(entry) = entry else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
                continue;
            };
            files.push(File::new(name, attrs_for(&meta)));
        }
        let key = format!("dir:{path}");
        self.dirs.insert(
            key.clone(),
            DirHandle {
                entries: files.into_iter(),
            },
        );
        Ok(Handle {
            id,
            handle: SftpHandle::from(key),
        })
    }

    async fn readdir(&mut self, id: u32, handle: SftpHandle) -> Result<Name, Self::Error> {
        let key = String::from_utf8(handle.into_bytes()).map_err(|_| StatusCode::BadMessage)?;
        let dir = self.dirs.get_mut(&key).ok_or(StatusCode::Failure)?;
        match dir.entries.next() {
            Some(file) => Ok(Name {
                id,
                files: vec![file],
            }),
            None => Err(StatusCode::Eof),
        }
    }

    async fn lstat(&mut self, id: u32, path: SftpString) -> Result<Attrs, Self::Error> {
        let target = self.resolve(&path).ok_or(StatusCode::NoSuchFile)?;
        let meta = std::fs::symlink_metadata(&target).map_err(|_| StatusCode::NoSuchFile)?;
        Ok(Attrs {
            id,
            attrs: attrs_for(&meta),
        })
    }

    async fn open(
        &mut self,
        id: u32,
        filename: SftpString,
        _pflags: OpenFlags,
        _attrs: FileAttributes,
    ) -> Result<Handle, Self::Error> {
        let target = self.resolve(&filename).ok_or(StatusCode::NoSuchFile)?;
        let meta = std::fs::symlink_metadata(&target).map_err(|_| StatusCode::NoSuchFile)?;
        if meta.file_type().is_symlink() || !meta.is_file() {
            return Err(StatusCode::NoSuchFile);
        }
        let bytes = std::fs::read(&target).map_err(|_| StatusCode::Failure)?;
        let key = format!("file:{filename}");
        self.files.insert(key.clone(), bytes);
        Ok(Handle {
            id,
            handle: SftpHandle::from(key),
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
        let bytes = self.files.get(&key).ok_or(StatusCode::NoSuchFile)?;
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
            self.dirs.remove(&key);
            self.files.remove(&key);
        }
        Ok(Status {
            id,
            status_code: StatusCode::Ok,
            error_message: "ok".to_string(),
            language_tag: "en-US".to_string(),
        })
    }

    async fn realpath(&mut self, id: u32, path: SftpString) -> Result<Name, Self::Error> {
        Ok(Name {
            id,
            files: vec![File::dummy(if path.is_empty() {
                "/".to_string()
            } else {
                path
            })],
        })
    }
}

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    let address = args.next().unwrap_or_else(|| "127.0.0.1:2222".to_string());
    let root = args
        .next()
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().expect("current dir"));
    let root = std::fs::canonicalize(&root).expect("fixture root must exist");
    assert!(root.is_dir(), "fixture root must be a directory");

    let config = Arc::new(russh::server::Config {
        keys: vec![PrivateKey::from_openssh(TEST_HOST_KEY).expect("parse test host key")],
        auth_rejection_time: std::time::Duration::from_millis(50),
        auth_rejection_time_initial: Some(std::time::Duration::from_millis(0)),
        ..Default::default()
    });

    let listener = tokio::net::TcpListener::bind(&address)
        .await
        .expect("bind fixture server address");
    println!("fixture SFTP server: {address}");
    println!("  serving: {}", root.display());
    println!("  login:   tester / secret (password), or any key");
    println!("  remote path: /");
    let mut server = FixtureServer { root };
    server
        .run_on_socket(config, &listener)
        .await
        .expect("fixture server");
}
