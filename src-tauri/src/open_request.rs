//! 打开请求通道:把命令行参数转换为待处理的打开路径。
//!
//! 启动参数与第二实例转交使用同一套解析规则:首项是可执行文件,忽略;
//! 其余非空参数按原样保留,由打开路由统一校验与归类(open-requests 规格)。

use std::ffi::OsString;

/// 从命令行参数提取打开路径:跳过首项(可执行文件),忽略空白参数。
pub fn paths_from_args<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    args.into_iter()
        .skip(1)
        .filter_map(|arg| {
            let text = arg.into().to_string_lossy().trim().to_string();
            if text.is_empty() { None } else { Some(text) }
        })
        .collect()
}

/// 当前进程的启动参数(首项为可执行文件)。
pub fn startup_paths() -> Vec<String> {
    paths_from_args(std::env::args_os())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_the_executable_argument() {
        let paths = paths_from_args(["osmr.exe", r"D:\docs\a.md"]);
        assert_eq!(paths, vec![r"D:\docs\a.md"]);
    }

    #[test]
    fn keeps_multiple_paths_in_order() {
        let paths = paths_from_args(["osmr.exe", "a.md", r"D:\folder"]);
        assert_eq!(paths, vec!["a.md", r"D:\folder"]);
    }

    #[test]
    fn ignores_empty_and_blank_arguments() {
        let paths = paths_from_args(["osmr.exe", "", "   ", "a.md"]);
        assert_eq!(paths, vec!["a.md"]);
    }

    #[test]
    fn no_arguments_yields_no_paths() {
        assert!(paths_from_args(["osmr.exe"]).is_empty());
    }
}
