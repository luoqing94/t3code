# T3 Code（Shell Mode Fork）增强功能与使用指南

本分支（`feat/shell-mode`）基于上游 [pingdotgg/t3code](https://github.com/pingdotgg/t3code)，以最小侵入方式增量扩展了一组面向日常高频开发的功能与快捷键，同时保持与官方版本完全隔离安装。

---

## 一、安装与升级（Linux CLI）

本 fork 使用独立的安装目录（默认 `~/.t3-shell`），不会覆盖官方 `pingdotgg/t3code` 的 `~/.t3`。

### 一键安装 / 升级到最新版

```bash
curl -fsSL https://raw.githubusercontent.com/luoqing94/t3code/feat/shell-mode/scripts/install-fork.sh | sh
export PATH="$HOME/.t3-shell/bin:$PATH"
t3 --version
```

### 安装指定版本

```bash
curl -fsSL https://raw.githubusercontent.com/luoqing94/t3code/feat/shell-mode/scripts/install-fork.sh | T3CODE_VERSION=0.1.13-shell.6 sh
```

### 常用环境变量

| 变量                     | 默认值              | 说明                                      |
| ------------------------ | ------------------- | ----------------------------------------- |
| `T3CODE_VERSION`         | 最新 GitHub Release | 指定要安装的版本号（如 `0.1.13-shell.6`） |
| `T3CODE_HOME`            | `~/.t3-shell`       | 数据与运行目录                            |
| `T3CODE_INSTALL_BIN_DIR` | `~/.t3-shell/bin`   | `t3` 可执行文件安装目录                   |
| `T3CODE_FORK_REPO`       | `luoqing94/t3code`  | 发布仓库                                  |

### 启动

```bash
t3
```

---

## 二、Fork 增强功能一览

### 1. Shell 模式（`shellMode`）

- **作用**：跳过 T3 内置 MCP 与 agent 注入，以更纯净的方式直接运行底层 CLI agent。
- **入口**：**设置（Settings） → 通用 / 高级设置** 中开启 **Shell 模式**。

### 2. 空闲 Provider 进程回收超时可配置

- **作用**：支持按需自定义空闲 provider 进程的超时回收时间，避免频繁重启进程或长期占用资源。
- **入口**：**设置（Settings）** 中调整空闲进程超时时间。

### 3. 上下文窗口与 Prompt Cache 命中率指示条

- **作用**：在聊天输入框区域直观展示当前会话的**上下文窗口占用**与 **Prompt Cache 命中率**，方便判断上下文膨胀与缓存复用情况。

### 4. 文件预览选中代码一键添加到对话附件

- **作用**：在右侧文件预览面板中框选代码片段后，可直接一键作为文件附件添加到当前聊天输入框中，无需手动复制路径与行号。

### 5. Markdown 左右对照预览（双向同步滚动）

- **作用**：打开 Markdown 文件时，可在预览工具栏点击分屏图标按钮，左侧显示可编辑/可框选引用的源码，右侧实时渲染 Markdown 预览，两侧滚动自动按比例双向同步。
- **入口**：右侧文件预览面板顶部工具栏的 **左右对照预览** 按钮（仅 Markdown 文件显示，状态持久化在本地）。

### 6. 侧边栏活跃对话标记与筛选

- **作用**：方便多任务并行管理，快速区分近期正在使用的活跃对话与沉底的历史对话：
  - **标题前绿点**：正在运行/待审批输入、在活跃时间窗口内有消息或 Agent 运行、或被手动标记为活跃的对话，标题前自动显示柔和绿点（纯浏览历史记录不会误触发，超期自动熄灭）。
  - **一键只看活跃对话**：侧边栏搜索框右侧新增脉冲图标筛选按钮，开启后仅展示活跃对话（保底保留当前打开的对话，搜索时仍查全量，刷新后记住开关状态）。
  - **右键常驻标记**：右键任意对话可选择 **标记为活跃 / 取消活跃标记**，手动标记的对话会常驻活跃直到手动取消。
- **配置入口**：**设置（Settings） → 通用（General） → 侧边栏（Sidebar） → 活跃对话时间窗口**（默认 `30` 分钟，支持 `15m` / `30m` / `60m` 快捷档位与 `1–1440` 分钟自定义）。

### 7. 独立代码语法配色与源码中文字体优化

- **作用**：在不改动整体界面主题的前提下，单独优化代码、文档源码预览、Diff 面板与聊天代码块的语法高亮配色和中文可读性：
  - **6 套明暗双模式内置预设**：支持 **默认（跟随主题）**、**Cursor**、**GitHub**、**One Dark Pro**、**Tokyo Night**、**Catppuccin** 一键切换，自动跟随明暗模式。
  - **导入 VS Code / Cursor 主题语法色**：支持直接导入本地 `.json` / `.jsonc` 主题文件，仅提取语法高亮色，不改动软件界面主题。
  - **10 项核心语法色自定义 + 实时预览**：支持展开微调正文、Markdown 标题、行内代码、关键字、字符串、注释、函数、类型、数字、属性颜色，并实时查看 Markdown + TypeScript 混合预览。
  - **Windows 源码中文黑体回退**：在代码等宽字体栈中补充 `"PingFang SC"` / `"Microsoft YaHei UI"` / `"Microsoft YaHei"` 回退，英文代码保持等宽对齐，中文告别宋体锯齿。
- **配置入口**：**设置（Settings） → 外观（Appearance） → 代码语法（Code syntax） → 代码语法配色（Code syntax theme）**。

---

## 三、新增快捷键（默认未绑定）

为避免与现有习惯或系统快捷键冲突，本 fork 新增的快捷键均**默认未绑定**。

### 配置方法

1. 打开 **设置（Settings） → 快捷键（Keybindings）**
2. 点击右上角 **添加快捷键（Add keybinding）**
3. 在命令列表中搜索下方名称或命令 ID 并绑定按键

### 命令列表

| 命令名称（中文 / 英文）                                        | 命令 ID                      | 所属分组                       | 行为说明                                                                                                                                                     |
| -------------------------------------------------------------- | ---------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 文件预览：切换渲染视图<br>`File Preview: Toggle Rendered View` | `filePreview.toggleRendered` | 预览与差异<br>`Preview & diff` | 在右侧文件预览面板聚焦时，切换 Markdown 等文件的渲染视图与源码视图                                                                                           |
| 文件预览：后退<br>`File Preview: Navigate Back`                | `filePreview.back`           | 预览与差异<br>`Preview & diff` | 在右侧文件预览面板聚焦时，沿浏览历史后退（支持跨文件及同文件行号跳转，按会话独立记录）                                                                       |
| 文件预览：前进<br>`File Preview: Navigate Forward`             | `filePreview.forward`        | 预览与差异<br>`Preview & diff` | 在右侧文件预览面板聚焦时，沿浏览历史前进                                                                                                                     |
| 文件预览：跳转到行<br>`File Preview: Go to Line`               | `filePreview.goToLine`       | 预览与差异<br>`Preview & diff` | 在右侧文件预览面板聚焦且处于源码 / 左右对照视图时，弹出跳行输入框，输入行号（支持 `行` 或 `行:列`）回车定位并高亮，同时记入浏览历史（纯渲染预览模式下禁用）  |
| 会话：上一个活动会话<br>`Thread: Previous Active`              | `thread.previousActive`      | 会话<br>`Thread`               | 切换到上一个**有过交互**（点击 / 滚轮 / 输入）的会话，自动跳过仅浏览未交互的会话；基于交互栈实现：跳过栈顶当前会话（不弹出），弹出并切换到首个非当前活动会话 |

---

## 四、发布流程（维护者）

推送符合 `v<version>-shell.<n>` 格式的 tag 到 `fork` 仓库会自动触发 GitHub Actions 构建并发布 Linux CLI Release：

```bash
git tag v0.1.13-shell.6
git push fork feat/shell-mode v0.1.13-shell.6
```
