import * as vscode from 'vscode';

// 全局状态：是否正在录音
let isRecording = false;
let savedClipboard = '';

// 停止录音并发送到 Qoder AI 的核心逻辑
// 这个函数由键盘快捷键触发，此时 quick chat 仍然保持焦点
async function stopAndSend() {
  if (!isRecording) { return; }
  isRecording = false;
  vscode.commands.executeCommand('setContext', 'voiceMicButton.isRecording', false);

  try {
    // Step 1: 停止录音（文字留在 quick chat 输入框，输入框仍有焦点）
    await vscode.commands.executeCommand('workbench.action.chat.stopListening');
    await new Promise(resolve => setTimeout(resolve, 300));

    // Step 2: 清空剪贴板
    await vscode.env.clipboard.writeText('');

    // Step 3: 全选 quick chat 输入框内容（因为快捷键不抢焦点，输入框仍聚焦）
    await vscode.commands.executeCommand('editor.action.selectAll');
    await new Promise(resolve => setTimeout(resolve, 100));

    // Step 4: 复制选中内容
    await vscode.commands.executeCommand('editor.action.clipboardCopyAction');
    await new Promise(resolve => setTimeout(resolve, 100));

    // Step 5: 关闭 quick chat
    await vscode.commands.executeCommand('workbench.action.quickchat.close');
    await new Promise(resolve => setTimeout(resolve, 200));

    // Step 6: 读取剪贴板
    const voiceText = (await vscode.env.clipboard.readText()).trim();

    // Step 7: 恢复剪贴板
    await vscode.env.clipboard.writeText(savedClipboard);
    savedClipboard = '';

    if (voiceText && voiceText.length > 0) {
      // Step 8: 发送到 Qoder AI 聊天
      await vscode.commands.executeCommand('workbench.action.aichat.sendText', {
        isNewChat: true,
        content: voiceText,
        isSend: true,
        chatMode: 'agent'
      });
      vscode.window.setStatusBarMessage('Voice sent: ' + voiceText.substring(0, 50) + (voiceText.length > 50 ? '...' : ''), 3000);
    } else {
      vscode.window.setStatusBarMessage('No voice text captured', 3000);
    }
  } catch (err: any) {
    vscode.window.setStatusBarMessage('Voice error: ' + err.message, 3000);
  }
}

class MicButtonViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'voiceMicButton.panel';

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    webviewView.webview.options = {
      enableScripts: true,
    };

    webviewView.webview.html = this.getHtml();

    const safeSend = (msg: any) => {
      try { webviewView.webview.postMessage(msg); } catch (_) {}
    };

    webviewView.webview.onDidReceiveMessage(async (message) => {
      if (message.command === 'startVoice') {
        safeSend({ command: 'voiceStarted' });

        try {
          // 保存剪贴板
          savedClipboard = await vscode.env.clipboard.readText();
          await vscode.env.clipboard.writeText('');

          // 设置录音状态（激活快捷键的 when 条件）
          isRecording = true;
          vscode.commands.executeCommand('setContext', 'voiceMicButton.isRecording', true);

          // 启动语音悬浮框
          safeSend({ command: 'log', text: 'Starting voice...' });
          await vscode.commands.executeCommand('workbench.action.chat.quickVoiceChat');
          safeSend({ command: 'log', text: 'Speak now, press Cmd+M to stop & send' });
        } catch (err: any) {
          safeSend({ command: 'log', text: 'Error: ' + err.message });
          isRecording = false;
          vscode.commands.executeCommand('setContext', 'voiceMicButton.isRecording', false);
          safeSend({ command: 'voiceStopped' });
        }
      } else if (message.command === 'stopVoice') {
        // 按钮点击停止：焦点已转到 webview，无法从 quick chat 复制
        // 直接调用 stopAndSend，但可能拿不到文字
        safeSend({ command: 'log', text: 'Button stop (focus lost, trying anyway)...' });
        await stopAndSend();
        safeSend({ command: 'voiceStopped' });
      }
    });
  }

  private getHtml(): string {
    return /*html*/ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }

    body {
      display: flex;
      flex-direction: column;
      align-items: center;
      min-height: 200px;
      background: transparent;
      font-family: var(--vscode-font-family);
      padding: 16px;
    }

    .mic-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding: 16px;
    }

    .mic-button {
      position: relative;
      width: 120px;
      height: 120px;
      border-radius: 50%;
      border: 3px solid var(--vscode-button-foreground, #fff);
      background: var(--vscode-button-background, #0078d4);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s ease;
      outline: none;
    }

    .mic-button:hover {
      transform: scale(1.08);
      background: var(--vscode-button-hoverBackground, #1a8cd8);
      box-shadow: 0 0 24px rgba(0, 120, 212, 0.4);
    }

    .mic-button:active { transform: scale(0.96); }

    .mic-button svg {
      width: 52px;
      height: 52px;
      fill: var(--vscode-button-foreground, #fff);
    }

    .mic-button.recording {
      background: #d32f2f;
      border-color: #ff5252;
      animation: pulse 1.5s ease-in-out infinite;
    }

    .mic-button.recording:hover { background: #b71c1c; }

    @keyframes pulse {
      0% { box-shadow: 0 0 0 0 rgba(211, 47, 47, 0.5); }
      70% { box-shadow: 0 0 0 20px rgba(211, 47, 47, 0); }
      100% { box-shadow: 0 0 0 0 rgba(211, 47, 47, 0); }
    }

    .mic-label {
      color: var(--vscode-foreground, #ccc);
      font-size: 13px;
      text-align: center;
      user-select: none;
    }

    .shortcut-hint {
      color: var(--vscode-descriptionForeground, #888);
      font-size: 11px;
      text-align: center;
      user-select: none;
      padding: 6px 12px;
      background: var(--vscode-badge-background, #333);
      border-radius: 4px;
      display: none;
    }

    .shortcut-hint.visible { display: block; }

    .version-label {
      color: var(--vscode-descriptionForeground, #888);
      font-size: 10px;
      text-align: center;
      user-select: none;
      margin-top: 4px;
      opacity: 0.7;
    }

    .debug-info {
      margin-top: 12px;
      padding: 10px;
      background: var(--vscode-editor-background);
      border-radius: 4px;
      font-size: 11px;
      color: var(--vscode-foreground);
      max-height: 120px;
      overflow-y: auto;
      width: 100%;
    }

    .copy-btn {
      margin-top: 8px;
      padding: 6px 12px;
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 11px;
    }
  </style>
</head>
<body>
  <div class="mic-container">
    <button class="mic-button" id="micBtn" title="Click to start voice input">
      <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/>
        <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
      </svg>
    </button>
    <span class="mic-label" id="micLabel">Click to speak</span>
    <span class="shortcut-hint" id="shortcutHint">Press Cmd+M to stop & send</span>
    <span class="version-label">v0.6.2</span>
  </div>

  <button class="copy-btn" id="copyBtn">Copy Log</button>
  <div class="debug-info" id="debugInfo">
    <div>Status: Ready</div>
  </div>

  <script>
    (function() {
      const vscode = acquireVsCodeApi();
      const btn = document.getElementById("micBtn");
      const label = document.getElementById("micLabel");
      const hint = document.getElementById("shortcutHint");
      const debugInfo = document.getElementById("debugInfo");
      let isRecording = false;

      function log(msg) {
        const time = new Date().toLocaleTimeString();
        debugInfo.innerHTML += "<div>[" + time + "] " + msg + "</div>";
        debugInfo.scrollTop = debugInfo.scrollHeight;
      }

      window.addEventListener("message", function(event) {
        const message = event.data;
        log("Recv: " + JSON.stringify(message));
        if (message.command === "voiceStarted") {
          isRecording = true;
          btn.classList.add("recording");
          label.textContent = "Listening...";
          hint.classList.add("visible");
        } else if (message.command === "voiceStopped") {
          isRecording = false;
          btn.classList.remove("recording");
          label.textContent = "Click to speak";
          hint.classList.remove("visible");
        } else if (message.command === "log") {
          log(">> " + message.text);
        }
      });

      btn.addEventListener("click", function() {
        if (!isRecording) {
          log("Start");
          isRecording = true;
          btn.classList.add("recording");
          label.textContent = "Listening...";
          hint.classList.add("visible");
          vscode.postMessage({ command: "startVoice" });
        }
        // 录音中点击按钮不做停止操作 —— 请用 Cmd+M
      });

      log("Ready v0.6.2");

      var copyBtn = document.getElementById("copyBtn");
      copyBtn.addEventListener("click", function() {
        navigator.clipboard.writeText(debugInfo.innerText).then(function() {
          copyBtn.textContent = "Copied!";
          setTimeout(function() { copyBtn.textContent = "Copy Log"; }, 2000);
        });
      });
    })();
  </script>
</body>
</html>`;
  }
}

export function activate(context: vscode.ExtensionContext) {
  const provider = new MicButtonViewProvider(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      MicButtonViewProvider.viewType,
      provider
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('voiceMicButton.startVoice', async () => {
      await vscode.commands.executeCommand('voiceMicButton.panel.focus');
    })
  );

  // 核心：键盘快捷键停止并发送（Cmd+M）
  // 快捷键不会抢走 quick chat 的焦点，所以 selectAll+copy 能正确作用
  context.subscriptions.push(
    vscode.commands.registerCommand('voiceMicButton.stopAndSend', async () => {
      await stopAndSend();
    })
  );
}

export function deactivate() {
  isRecording = false;
}
