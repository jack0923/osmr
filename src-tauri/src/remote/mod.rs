//! 远程工作区:连接、凭据、远程路径与 IO 通道。
//!
//! 模块边界(设计 D2–D8):
//! - `credentials`:凭据经系统凭据管理器保管,失败回退会话缓存;
//! - `connection`:SSH 认证、TOFU 指纹与连接超时;
//! - 后续:远程路径守卫、远程扫描与轮询 (任务 3.2、5–6)。

pub mod connection;
pub mod credentials;
pub mod path;
pub mod poll;
pub mod scan;
pub mod session;
