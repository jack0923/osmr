//! 远程工作区集成测试:连接、认证、SFTP 子系统协商与目录列举。

mod remote_common;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn connects_and_lists_remote_directory() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            let (_session, sftp) = remote_common::connect(addr, None).await;

            let mut names: Vec<String> = sftp
                .read_dir("/")
                .await
                .expect("list /")
                .map(|entry| entry.file_name())
                .collect();
            names.sort();
            assert_eq!(
                names,
                vec![
                    ".hidden".to_string(),
                    "README.md".to_string(),
                    "docs".to_string()
                ],
                "root listing"
            );

            let mut nested: Vec<String> = sftp
                .read_dir("/docs")
                .await
                .expect("list /docs")
                .map(|entry| entry.file_name())
                .collect();
            nested.sort();
            assert_eq!(
                nested,
                vec!["guide.md".to_string(), "spec.yml".to_string()],
                "docs listing"
            );

            // 浅扫轮询依赖的目录元数据:类型与 mtime 必须可用。
            let meta = sftp.symlink_metadata("/docs").await.expect("lstat /docs");
            assert!(meta.is_dir(), "dir flag present");
            assert!(meta.mtime.is_some(), "mtime present");
        })
        .await;
    server_result.expect("server shutdown");
}
