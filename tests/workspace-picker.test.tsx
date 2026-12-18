import type { ComponentProps } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionEntry, WorkspaceRegistryEntry } from "../src/types/ipc";

vi.mock("../src/api/commands", () => ({
  connectionsList: vi.fn(),
  connectionCreate: vi.fn(),
  connectionUpdate: vi.fn(),
  connectionDelete: vi.fn(),
  connectionProbe: vi.fn(),
  connectionProbeInput: vi.fn(),
  connectionTrustHost: vi.fn(),
}));

vi.mock("../src/api/events", () => ({
  subscribeRemoteOpenStages: vi.fn(async () => () => {}),
}));

import * as commands from "../src/api/commands";
import { WorkspacePicker } from "../src/components/WorkspacePicker";

function entry(
  overrides: Partial<WorkspaceRegistryEntry> = {},
): WorkspaceRegistryEntry {
  return {
    key: "l1",
    displayPath: "D:\\ws",
    lastOpenedAt: 1_700_000_000_000,
    available: true,
    connectionId: null,
    remotePath: null,
    ...overrides,
  };
}

const REMOTE_ENTRY = entry({
  key: "r1",
  displayPath: "dev@build-01  /srv/project",
  connectionId: "c1",
  remotePath: "/srv/project",
});

const CONNECTION: ConnectionEntry = {
  id: "c1",
  host: "build-01",
  port: 22,
  user: "dev",
  name: "build-01",
  auth: "password",
  keyPath: null,
  hostKeyFingerprint: "SHA256:pinned",
};

type Props = ComponentProps<typeof WorkspacePicker>;

function setup(overrides: Partial<Props> = {}) {
  const props: Props = {
    recent: [],
    onClose: vi.fn(),
    onOpenLocalFolder: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenLocalEntry: vi.fn(),
    requestRemoteOpen: vi.fn(async () => "opened" as const),
    onRemoveRecent: vi.fn(),
    onRegistryChanged: vi.fn(),
    ...overrides,
  };
  render(<WorkspacePicker {...props} />);
  return props;
}

async function openRemoteView(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "打开远程文件夹" }));
  expect(await screen.findByText("build-01")).toBeInTheDocument();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(commands.connectionsList).mockResolvedValue([CONNECTION]);
  vi.mocked(commands.connectionProbe).mockResolvedValue({
    fingerprint: "SHA256:new-host",
    matchesPinned: false,
  });
  vi.mocked(commands.connectionTrustHost).mockResolvedValue(undefined);
  vi.mocked(commands.connectionProbeInput).mockResolvedValue({
    fingerprint: "SHA256:probe-ok",
    matchesPinned: true,
  });
  vi.mocked(commands.connectionDelete).mockResolvedValue(true);
  vi.mocked(commands.connectionCreate).mockResolvedValue({
    connection: { ...CONNECTION, id: "c2", name: "new-host" },
    credentialPersistence: "system",
  });
  vi.mocked(commands.connectionUpdate).mockResolvedValue({
    connection: { ...CONNECTION, host: "build-02" },
    credentialPersistence: null,
  });
});

describe("工作区选择器:最近列表", () => {
  it("无历史时显示欢迎视图与三个打开入口", async () => {
    const props = setup();
    const user = userEvent.setup();

    expect(screen.getByText(/还没有打开过工作区/)).toBeInTheDocument();
    const localButton = screen.getByRole("button", { name: "打开本地文件夹" });
    // 标题与底部操作不随内容滚动:按钮位于滚动区之外。
    expect(localButton.closest('[data-slot="dialog-body"]')).toBeNull();
    await user.click(localButton);
    expect(props.onOpenLocalFolder).toHaveBeenCalledTimes(1);

    const fileButton = screen.getByRole("button", { name: "打开文件" });
    expect(fileButton.closest('[data-slot="dialog-body"]')).toBeNull();
    await user.click(fileButton);
    expect(props.onOpenFile).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "打开远程文件夹" })).toBeInTheDocument();
  });

  it("本地与远程条目混排,本地条目交给 App 打开", async () => {
    const props = setup({ recent: [entry(), REMOTE_ENTRY] });
    const user = userEvent.setup();

    expect(screen.getByText("D:\\ws")).toBeInTheDocument();
    const remoteRow = screen.getByRole("button", { name: /^dev@build-01/ });
    expect(remoteRow).toBeInTheDocument();
    expect(remoteRow).not.toHaveAttribute("title");
    await user.hover(remoteRow);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "dev@build-01 /srv/project",
    );
    await user.click(
      screen.getByText("D:\\ws", { selector: '[data-slot="item-title"]' }),
    );
    expect(props.onOpenLocalEntry).toHaveBeenCalledWith("D:\\ws");
  });

  it("远程条目行内呈现连接中,成功后关闭选择器", async () => {
    let resolveOpen!: (value: "opened") => void;
    const requestRemoteOpen = vi.fn(
      () =>
        new Promise<"opened" | "deferred">((resolve) => {
          resolveOpen = resolve;
        }),
    );
    const props = setup({ recent: [REMOTE_ENTRY], requestRemoteOpen });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /^dev@build-01/ }));
    expect(requestRemoteOpen).toHaveBeenCalledWith("c1", "/srv/project");
    expect(screen.getByText("正在连接…")).toBeInTheDocument();

    resolveOpen("opened");
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it("远程条目失败时行内报错且不关闭", async () => {
    const requestRemoteOpen = vi.fn(async () => {
      throw { code: "CONNECTION_FAILED", message: "down" };
    });
    const props = setup({ recent: [REMOTE_ENTRY], requestRemoteOpen });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /^dev@build-01/ }));
    expect(await screen.findByText(/无法连接服务器/)).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("不可用条目标记：本地禁用，远程可点击重试", async () => {
    const requestRemoteOpen = vi.fn(async () => "opened" as const);
    const props = setup({
      recent: [
        entry({ key: "l1", available: false }),
        entry({
          key: "r1",
          displayPath: "dev@build-01  /srv/project",
          available: false,
          connectionId: "c1",
          remotePath: "/srv/project",
        }),
      ],
      requestRemoteOpen,
    });
    const user = userEvent.setup();

    expect(screen.getByText("路径已不在")).toBeInTheDocument();
    expect(screen.getByText(/连接不可用 · 点击重试/)).toBeInTheDocument();
    await user.click(
      screen.getByText("D:\\ws", { selector: '[data-slot="item-title"]' }),
    );
    expect(props.onOpenLocalEntry).not.toHaveBeenCalled();

    // 远程条目允许点击重试，成功后关闭选择器。
    await user.click(screen.getByRole("button", { name: /^dev@build-01/ }));
    expect(requestRemoteOpen).toHaveBeenCalledWith("c1", "/srv/project");
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it("X 移除最近条目", async () => {
    const props = setup({ recent: [entry()] });
    const user = userEvent.setup();

    await user.click(
      screen.getByRole("button", { name: "移除最近记录：D:\\ws" }),
    );
    expect(props.onRemoveRecent).toHaveBeenCalledWith("l1");
  });

  it("远程条目与本地同一移除语义", async () => {
    const props = setup({ recent: [REMOTE_ENTRY] });
    const user = userEvent.setup();

    await user.click(
      screen.getByRole("button", { name: /移除最近记录：dev@build-01/ }),
    );
    expect(props.onRemoveRecent).toHaveBeenCalledWith("r1");
  });

  it("键盘 ↑/↓ 导航、Enter 打开、Esc 关闭", async () => {
    const props = setup({
      recent: [
        entry({ key: "a", displayPath: "A" }),
        entry({ key: "b", displayPath: "B" }),
      ],
    });

    const first = screen.getByRole("button", { name: /^A/ });
    await waitFor(() => expect(first).toHaveFocus());

    fireEvent.keyDown(window, { key: "ArrowDown" });
    const second = screen.getByRole("button", { name: /^B/ });
    expect(second).toHaveFocus();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onOpenLocalEntry).toHaveBeenCalledWith("B");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe("工作区选择器:远程视图", () => {
  const user = userEvent.setup();

  async function typePathAndOpen(path = "/srv/project") {
    const input = screen.getByLabelText("远程路径");
    await user.clear(input);
    await user.type(input, path);
    await user.click(screen.getByRole("button", { name: "连接并打开" }));
  }

  it("选择连接并打开远程工作区", async () => {
    const props = setup();
    await openRemoteView(user);
    await typePathAndOpen();

    await waitFor(() =>
      expect(props.requestRemoteOpen).toHaveBeenCalledWith("c1", "/srv/project"),
    );
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["AUTH_FAILED", /认证失败/],
    ["CONNECTION_FAILED", /无法连接服务器/],
    ["NOT_A_DIRECTORY", /远程路径不存在或不是文件夹/],
    ["HOST_KEY_CHANGED", /主机指纹已变更/],
  ])("错误码 %s 内联提示并保留输入", async (code, message) => {
    const requestRemoteOpen = vi.fn(async () => {
      throw { code, message: "failure" };
    });
    setup({ requestRemoteOpen });
    await openRemoteView(user);
    await typePathAndOpen();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText("远程路径")).toHaveValue("/srv/project");
  });

  it("首次连接先展示指纹,确认锁定后才打开", async () => {
    vi.mocked(commands.connectionsList).mockResolvedValue([
      { ...CONNECTION, hostKeyFingerprint: null },
    ]);
    const props = setup();
    await openRemoteView(user);
    await typePathAndOpen("/srv/new");

    await waitFor(() =>
      expect(commands.connectionProbe).toHaveBeenCalledWith("c1"),
    );
    const confirmation = await screen.findByRole("alertdialog", {
      name: "主机指纹确认",
    });
    expect(confirmation).toHaveAttribute("aria-modal", "true");
    expect(confirmation).toHaveTextContent("SHA256:new-host");
    expect(props.requestRemoteOpen).not.toHaveBeenCalled();

    await user.click(
      within(confirmation).getByRole("button", { name: "确认并打开" }),
    );
    await waitFor(() =>
      expect(commands.connectionTrustHost).toHaveBeenCalledWith(
        "c1",
        "SHA256:new-host",
      ),
    );
    await waitFor(() =>
      expect(props.requestRemoteOpen).toHaveBeenCalledWith("c1", "/srv/new"),
    );
  });

  it("主机指纹确认可取消并归还焦点", async () => {
    vi.mocked(commands.connectionsList).mockResolvedValue([
      { ...CONNECTION, hostKeyFingerprint: null },
    ]);
    const props = setup();
    await openRemoteView(user);
    const pathInput = screen.getByLabelText("远程路径");
    await user.clear(pathInput);
    await user.type(pathInput, "/srv/new");
    const trigger = screen.getByRole("button", { name: "连接并打开" });
    trigger.focus();
    await user.click(trigger);

    const confirmation = await screen.findByRole("alertdialog", {
      name: "主机指纹确认",
    });
    await user.click(
      within(confirmation).getByRole("button", { name: "取消" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
    expect(commands.connectionTrustHost).not.toHaveBeenCalled();
    expect(props.requestRemoteOpen).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("删除连接前确认级联范围并刷新最近列表", async () => {
    const props = setup({ recent: [REMOTE_ENTRY] });
    await openRemoteView(user);

    const trigger = screen.getByRole("button", {
      name: "删除连接：build-01",
    });
    await user.click(trigger);
    const dialog = await screen.findByRole("alertdialog", {
      name: "删除连接确认",
    });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent(/1 个最近记录与私有数据/);

    await user.click(within(dialog).getByRole("button", { name: "删除连接" }));
    await waitFor(() =>
      expect(commands.connectionDelete).toHaveBeenCalledWith("c1"),
    );
    expect(props.onRegistryChanged).toHaveBeenCalledTimes(1);
  });

  it("删除连接确认支持 Escape 取消并归还焦点", async () => {
    setup({ recent: [REMOTE_ENTRY] });
    await openRemoteView(user);
    const trigger = screen.getByRole("button", {
      name: "删除连接：build-01",
    });
    trigger.focus();
    await user.click(trigger);
    await screen.findByRole("alertdialog", { name: "删除连接确认" });

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
    expect(commands.connectionDelete).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("新建连接保存后进入连接列表", async () => {
    setup();
    await openRemoteView(user);

    await user.click(screen.getByRole("button", { name: /新建连接/ }));
    await user.type(screen.getByLabelText("主机"), "10.0.0.5");
    await user.type(screen.getByLabelText("用户名"), "me");
    await user.type(screen.getByLabelText("密码"), "pw");
    await user.click(screen.getByRole("button", { name: "保存连接" }));

    await waitFor(() =>
      expect(commands.connectionCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          host: "10.0.0.5",
          user: "me",
          secret: "pw",
          auth: "password",
        }),
      ),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("主机")).not.toBeInTheDocument(),
    );
  });

  it("认证方式切换到密钥文件并提交路径", async () => {
    setup();
    await openRemoteView(user);

    await user.click(screen.getByRole("button", { name: /新建连接/ }));
    const trigger = screen.getByRole("combobox", { name: "认证方式" });
    expect(trigger).toHaveTextContent("密码");
    await user.click(trigger);
    const listbox = await screen.findByRole("listbox");
    await user.click(within(listbox).getByRole("option", { name: "密钥文件" }));

    expect(screen.getByRole("combobox", { name: "认证方式" })).toHaveTextContent(
      "密钥文件",
    );
    expect(screen.getByLabelText("密钥文件路径")).toBeInTheDocument();
    await user.type(screen.getByLabelText("主机"), "10.0.0.5");
    await user.type(screen.getByLabelText("用户名"), "me");
    await user.type(
      screen.getByLabelText("密钥文件路径"),
      "/home/me/.ssh/id_ed25519",
    );
    await user.click(screen.getByRole("button", { name: "保存连接" }));

    await waitFor(() =>
      expect(commands.connectionCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          auth: "keyFile",
          keyPath: "/home/me/.ssh/id_ed25519",
        }),
      ),
    );
  });

  it("新建连接可先检测连通性", async () => {
    setup();
    await openRemoteView(user);

    await user.click(screen.getByRole("button", { name: /新建连接/ }));
    await user.type(screen.getByLabelText("主机"), "10.0.0.5");
    await user.type(screen.getByLabelText("用户名"), "me");
    await user.type(screen.getByLabelText("密码"), "pw");
    await user.click(screen.getByRole("button", { name: "检测连接" }));

    await waitFor(() =>
      expect(commands.connectionProbeInput).toHaveBeenCalledWith(
        expect.objectContaining({
          host: "10.0.0.5",
          user: "me",
          secret: "pw",
        }),
      ),
    );
    expect(await screen.findByText(/连接成功 · 主机指纹/)).toBeInTheDocument();
    // 检测不写入注册表。
    expect(commands.connectionCreate).not.toHaveBeenCalled();
  });

  it("检测失败时内联提示认证错误", async () => {
    vi.mocked(commands.connectionProbeInput).mockRejectedValue({
      code: "AUTH_FAILED",
      message: "bad password",
    });
    setup();
    await openRemoteView(user);

    await user.click(screen.getByRole("button", { name: /新建连接/ }));
    await user.type(screen.getByLabelText("主机"), "10.0.0.5");
    await user.type(screen.getByLabelText("用户名"), "me");
    await user.type(screen.getByLabelText("密码"), "bad");
    await user.click(screen.getByRole("button", { name: "检测连接" }));

    expect(await screen.findByText(/认证失败/)).toBeInTheDocument();
    expect(commands.connectionCreate).not.toHaveBeenCalled();
  });

  it("编辑连接保留标识并提交新字段", async () => {
    setup();
    await openRemoteView(user);

    await user.click(
      screen.getByRole("button", { name: "编辑连接：build-01" }),
    );
    const host = screen.getByLabelText("主机");
    expect(host).toHaveValue("build-01");
    await user.clear(host);
    await user.type(host, "build-02");
    await user.click(screen.getByRole("button", { name: "保存连接" }));

    await waitFor(() =>
      expect(commands.connectionUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: "c1", host: "build-02" }),
      ),
    );
  });
});