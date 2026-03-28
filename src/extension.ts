import * as vscode from 'vscode';

let isRecording = false;
let savedClipboard = '';
let currentProvider: MicButtonViewProvider | undefined;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 从 quick chat 输入框提取文字并发送到 Qoder AI
async function extractAndSend(): Promise<void> {
  try {
    // Step 1: 停止录音（文字留在 quick chat 输入框）
    await vscode.commands.executeCommand('workbench.action.chat.stopListening');
    await sleep(300);

    // Step 2: 清空剪贴板
    await vscode.env.clipboard.writeText('');

    // Step 3: 全选 quick chat 输入框内容并复制
    await vscode.commands.executeCommand('editor.action.selectAll');
    await sleep(100);
    await vscode.commands.executeCommand('editor.action.clipboardCopyAction');
    await sleep(100);

    // Step 4: 关闭 quick chat
    await vscode.commands.executeCommand('workbench.action.quickchat.close');
    await sleep(200);

    // Step 5: 读取语音文字
    const voiceText = (await vscode.env.clipboard.readText()).trim();

    // Step 6: 恢复剪贴板
    await vscode.env.clipboard.writeText(savedClipboard);
    savedClipboard = '';

    if (voiceText && voiceText.length > 0) {
      const config = vscode.workspace.getConfiguration('voiceMicButton');
      const chatMode = config.get<string>('chatMode', 'agent');
      const autoSend = config.get<boolean>('autoSend', true);
      const newChat = config.get<boolean>('newChat', true);

      await vscode.commands.executeCommand('workbench.action.aichat.sendText', {
        isNewChat: newChat,
        content: voiceText,
        isSend: autoSend,
        chatMode: chatMode
      });
      vscode.window.setStatusBarMessage('Voice: ' + voiceText.substring(0, 60) + (voiceText.length > 60 ? '...' : ''), 5000);
    } else {
      vscode.window.setStatusBarMessage('Voice: no text captured', 3000);
    }
  } catch (err: any) {
    vscode.window.setStatusBarMessage('Voice error: ' + err.message, 5000);
  }
}

function setRecordingState(recording: boolean) {
  isRecording = recording;
  vscode.commands.executeCommand('setContext', 'voiceMicButton.isRecording', recording);
  if (currentProvider) {
    currentProvider.notifyState(recording);
  }
}

// Cmd+M 触发：quick chat 保持焦点，直接提取
async function stopAndSend(): Promise<void> {
  if (!isRecording) { return; }
  setRecordingState(false);
  await extractAndSend();
}

// 按钮点击停止：焦点已在 webview，先恢复 quick chat 焦点再提取
async function buttonStopAndSend(): Promise<void> {
  if (!isRecording) { return; }
  setRecordingState(false);

  try {
    // 关键：toggle 把焦点还给 quick chat 输入框
    await vscode.commands.executeCommand('workbench.action.quickchat.toggle');
    await sleep(400);
  } catch (_) {}

  await extractAndSend();
}

class MicButtonViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'voiceMicButton.panel';
  private _webviewView: vscode.WebviewView | undefined;

  constructor(private readonly extensionUri: vscode.Uri) {}

  public notifyState(recording: boolean) {
    if (!this._webviewView) { return; }
    try {
      this._webviewView.webview.postMessage({
        command: recording ? 'voiceStarted' : 'voiceStopped'
      });
    } catch (_) {}
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    this._webviewView = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = this.getHtml();

    webviewView.webview.onDidReceiveMessage(async (message) => {
      if (message.command === 'startVoice') {
        if (isRecording) { return; }
        try {
          savedClipboard = await vscode.env.clipboard.readText();
          await vscode.env.clipboard.writeText('');
          setRecordingState(true);
          await vscode.commands.executeCommand('workbench.action.chat.quickVoiceChat');
        } catch (_) {
          setRecordingState(false);
        }
      } else if (message.command === 'stopVoice') {
        await buttonStopAndSend();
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
      padding: 20px 16px;
    }
    .mic-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
    }
    .mic-button {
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
    .mic-button.recording svg { width: 40px; height: 40px; }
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
      min-height: 20px;
    }
    .shortcut-hint {
      color: var(--vscode-descriptionForeground, #888);
      font-size: 11px;
      text-align: center;
      user-select: none;
      padding: 4px 10px;
      background: var(--vscode-badge-background, #333);
      border-radius: 4px;
      opacity: 0;
      transition: opacity 0.3s;
    }
    .shortcut-hint.visible { opacity: 1; }
    .mode-badge {
      color: var(--vscode-badge-foreground, #fff);
      background: var(--vscode-badge-background, #333);
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 10px;
      user-select: none;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .version-label {
      color: var(--vscode-descriptionForeground, #888);
      font-size: 10px;
      user-select: none;
      opacity: 0.5;
      margin-top: 8px;
    }
  </style>
</head>
<body>
  <div class="mic-container">
    <button class="mic-button" id="micBtn" title="Click to start/stop voice input">
      <svg id="micIcon" viewBox="0 0 24 24">
        <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/>
        <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
      </svg>
      <svg id="stopIcon" viewBox="0 0 24 24" style="display:none">
        <rect x="6" y="6" width="12" height="12" rx="2"/>
      </svg>
    </button>
    <span class="mic-label" id="micLabel">Click to speak</span>
    <span class="shortcut-hint" id="shortcutHint">or press Cmd+M</span>
    <span class="mode-badge" id="modeBadge">agent</span>
    <span class="version-label">v1.0.0</span>
  </div>
  <script>
    (function() {
      var vscode = acquireVsCodeApi();
      var btn = document.getElementById("micBtn");
      var label = document.getElementById("micLabel");
      var hint = document.getElementById("shortcutHint");
      var micIcon = document.getElementById("micIcon");
      var stopIcon = document.getElementById("stopIcon");
      var recording = false;

      function setRecording(on) {
        recording = on;
        if (on) {
          btn.classList.add("recording");
          micIcon.style.display = "none";
          stopIcon.style.display = "block";
          label.textContent = "Listening... click to stop";
          hint.classList.add("visible");
        } else {
          btn.classList.remove("recording");
          micIcon.style.display = "block";
          stopIcon.style.display = "none";
          label.textContent = "Click to speak";
          hint.classList.remove("visible");
        }
      }

      window.addEventListener("message", function(event) {
        var msg = event.data;
        if (msg.command === "voiceStarted") { setRecording(true); }
        else if (msg.command === "voiceStopped") { setRecording(false); }
      });

      btn.addEventListener("click", function() {
        if (recording) {
          vscode.postMessage({ command: "stopVoice" });
        } else {
          vscode.postMessage({ command: "startVoice" });
        }
      });
    })();
  </script>
</body>
</html>`;
  }
}

export function activate(context: vscode.ExtensionContext) {
  const provider = new MicButtonViewProvider(context.extensionUri);
  currentProvider = provider;

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(MicButtonViewProvider.viewType, provider)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('voiceMicButton.startVoice', async () => {
      await vscode.commands.executeCommand('voiceMicButton.panel.focus');
    })
  );

  // Cmd+M: 快捷键停止并发送（不抢焦点）
  context.subscriptions.push(
    vscode.commands.registerCommand('voiceMicButton.stopAndSend', async () => {
      await stopAndSend();
    })
  );
}

export function deactivate() {
  isRecording = false;
}
