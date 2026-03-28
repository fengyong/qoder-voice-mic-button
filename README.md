# Voice Mic Button

Qoder 侧边栏语音输入插件：一键语音，直达 AI 聊天。

## 目标

在 Qoder 侧边栏提供一个大型麦克风按钮，点击后启动语音识别，识别结果自动发送到 Qoder AI 聊天框。

## 最终方案

```
[点击麦克风] → [quickVoiceChat 语音识别] → [提取识别文字] → [aichat.sendText 发送到 Qoder AI]
```

整个流程由三个已验证的环节组成：

| 环节 | 命令 | 状态 |
|------|------|------|
| 语音识别 | `workbench.action.chat.quickVoiceChat` | 已验证 (v0.4.4) |
| 文字提取 | `selectAll` + `clipboardCopy` from quick chat | 验证中 (v0.6.0) |
| 发送到 AI | `workbench.action.aichat.sendText` + 对象参数 | 已验证 (v0.5.4) |

## 核心突破点

### 真正的阻碍性问题

经过 15+ 个版本的迭代探索，真正的阻碍性问题只有**一个**：

> **Qoder 存在两套完全独立的聊天系统，语音命令和 AI 聊天之间没有内置桥梁。**

- **VS Code 标准聊天** (`workbench.action.chat.*`) — 所有语音命令的归属
- **Qoder AI 聊天** (`workbench.action.aichat.*`) — 用户实际使用的 AI 对话

所有语音识别命令（`quickVoiceChat`、`startVoiceChat`、`voiceChatInChatView` 等）都属于 VS Code 标准聊天体系。语音识别完全正常工作，但识别结果只会进入 VS Code 标准聊天，**不会**自动到达 Qoder AI 聊天。

这意味着：不管语音识别多完美，文字都到不了用户想要的地方。

### 关键发现：`aichat.sendText` 的正确调用方式

这是打通两套系统的唯一钥匙。通过分析 Qoder 应用程序包源码（`Qoder.app/Contents/Resources/app/out/vs/workbench/workbench.desktop.main.js`），发现：

```js
// 错误：传字符串，静默无效果
await vscode.commands.executeCommand('workbench.action.aichat.sendText', '你好');

// 正确：传对象参数
await vscode.commands.executeCommand('workbench.action.aichat.sendText', {
  isNewChat: true,       // 是否新建聊天
  content: '你好',       // 文字内容
  isSend: true,          // 是否自动发送（false 则只填入不发送）
  chatMode: 'agent'      // agent | experts | chat | plan
});
```

**v0.5.4 验证结果**：用此方式调用，文字成功出现在 Qoder AI 聊天框并自动发送。

### 发现过程复盘

这个突破点的发现经历了以下步骤：

1. **v0.5.2 — 先猜测字符串参数**：直觉上认为 `aichat.sendText` 应该接受字符串，于是传入 `'test message'`。命令执行无报错，但聊天框毫无反应。这是最具迷惑性的地方——没有任何错误提示，只是静默失败。

2. **v0.5.3 — 确认字符串确实无效**：多次尝试不同字符串写法，均无效果。此时陷入僵局：命令存在、可以执行、不报错，但就是不工作。

3. **关键动作 — 逆向分析 Qoder 源码**：既然公开 API 文档不存在，直接去读 Qoder 应用程序包的打包源码。搜索路径：
   ```
   /Applications/Qoder.app/Contents/Resources/app/out/vs/workbench/workbench.desktop.main.js
   ```
   在这个巨大的压缩 JS 文件中搜索 `aichat.sendText`，找到了命令注册处的参数解构代码，发现它期望的是一个**对象**，包含 `isNewChat`、`content`、`isSend`、`chatMode` 等字段。

4. **同时发现类型定义文件**：在 Qoder 内置扩展目录中找到了类型声明：
   ```
   /Applications/Qoder.app/Contents/Resources/app/extensions/aicoding-deeplink/vscode.aicoding.d.ts
   ```
   进一步确认了参数结构。

5. **v0.5.4 — 验证成功**：用正确的对象参数调用，`"Hello from voice mic button test!"` 出现在 Qoder AI 聊天框中，整条消息被成功发送。

**教训**：当 VS Code 扩展命令静默失败且无文档时，直接分析宿主应用的打包源码是最有效的手段。Qoder 基于 VS Code，其命令注册逻辑都在 `workbench.desktop.main.js` 中，虽然是压缩代码，但通过关键字搜索仍可定位到参数格式。

## 架构

```
[Webview 按钮] --postMessage--> [Extension Host] --executeCommand--> [Qoder 内部命令]
```

- 前端：Webview 中的 HTML/CSS/JS 麦克风按钮
- 后端：Extension Host 中监听消息，调用 VS Code / Qoder 命令
- 通信：`postMessage` / `onDidReceiveMessage` 双向通信

## 探索历程（简要）

| 版本 | 尝试 | 结果 |
|------|------|------|
| v0.1.x | `voiceChatInChatView` | 命令返回 undefined，静默失败 |
| v0.2.0 | Webview 内 Web Speech API | 沙箱禁止麦克风访问 |
| v0.3.x | 命令枚举诊断 | 发现 Qoder 双聊天系统和完整语音命令集 |
| v0.3.9 | `aichat.open` + postMessage | **Qoder 崩溃** — UI 切换销毁 webview |
| v0.4.1 | `startVoiceChat` | 有录音动画，但文字不进聊天 |
| **v0.4.4** | **`quickVoiceChat`** | **突破：语音识别文字首次出现** |
| v0.4.6 | `chat.copyAll` 提取文字 | 复制了 webview 日志而非聊天内容 |
| v0.5.1 | `quickchat.openInChatView` | 文字进了 VS Code 标准聊天，不是 Qoder AI |
| v0.5.3 | `aichat.sendText` + 字符串 | 无报错但无效果 |
| **v0.5.4** | **`aichat.sendText` + 对象参数** | **突破：文字成功到达 Qoder AI 聊天** |
| v0.6.0 | 完整管线整合 | 验证中 |

## 踩坑记录

### `aichat.open` 会摧毁 webview
调用 `workbench.action.aichat.open` 会切换 UI 面板，导致我们的侧边栏 webview 被销毁。后续 `postMessage` 调用会导致 Qoder 严重异常（DevTools 都打不开）。**所有 `postMessage` 必须用 `safeSend` 包裹**。

### 扩展版本缓存
Qoder 有扩展缓存机制。如果不更新 `package.json` 版本号，安装后可能加载旧代码。**每次修改必须同时更新 `package.json` 和 HTML 中的版本号**。

### 重启方式
安装新版本后必须 **Cmd+Q 完全退出 Qoder 再重新打开**，Reload Window 不足以加载新扩展。

## 开发指南

### 编译安装
```bash
cd /Users/fengyong/qoder/voice-mic-button && \
npm run compile && \
rm -f voice-mic-button-*.vsix && \
echo "y" | npm run package && \
/Applications/Qoder.app/Contents/Resources/app/bin/code --install-extension voice-mic-button-*.vsix
```

### safeSend 模式
```js
const safeSend = (msg: any) => {
  try { webviewView.webview.postMessage(msg); } catch (_) {}
};
```
