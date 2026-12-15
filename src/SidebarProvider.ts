import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { SecretScanner } from '../packages/scanner/src';

export class SidebarProvider implements vscode.WebviewViewProvider {
    private static readonly ALLOWED_COMMANDS = new Set([
        'quell.openFile',
        'quell.enableAiShield',
        'quell.disableAiShield',
        'quell.toggleAutoSanitize',
        'quell.copyRedacted',
        'quell.sanitizedPaste',
        'quell.scanWorkspace',
        'quell.redactActiveFile',
        'quell.restoreSecrets',
        'quell.showLog',
        'quell.clearVault',
        'quell.scanForInjection',
        'quell.stripHiddenCharacters',
    ]);

    private _view?: vscode.WebviewView;
    private sessionScans = 0;
    private sessionSecrets = 0;
    private scanResults: Array<{ file: string; count: number; types: string[] }> = [];
    private _aiShieldActive = false;
    private _clipboardWarning = false;
    private _injectionFindings = 0;
    private _injectionCritical = 0;

    constructor(private readonly _extensionUri: vscode.Uri) { }

    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._view = webviewView;
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri]
        };
        webviewView.webview.html = this.getHtmlForWebview();
        webviewView.webview.onDidReceiveMessage(data => {
            switch (data.type) {
                case 'action':
                    if (typeof data.command === 'string' && SidebarProvider.ALLOWED_COMMANDS.has(data.command)) {
                        if (data.args) {
                            vscode.commands.executeCommand(data.command, ...data.args);
                        } else {
                            vscode.commands.executeCommand(data.command);
                        }
                    } else {
                        console.error('Quell: Blocked execution of unauthorized command from webview:', data.command);
                    }
                    break;
            }
        });
    }

    public recordScan(secretCount: number, findings?: Array<{ file: string; count: number; types: string[] }>): void {
        this.sessionScans++;
        this.sessionSecrets += secretCount;
        if (findings) { this.scanResults = findings; }
        this.refresh();
    }

    /** Records the outcome of an inbound (prompt-injection) scan. */
    public recordInjectionScan(total: number, critical: number): void {
        this._injectionFindings = total;
        this._injectionCritical = critical;
        this.refresh();
    }

    public setAiShield(active: boolean): void {
        this._aiShieldActive = active;
        this.refresh();
    }

    public setClipboardWarning(active: boolean): void {
        this._clipboardWarning = active;
        this.refresh();
    }

    public refresh(): void {
        if (this._view) {
            this._view.webview.html = this.getHtmlForWebview();
        }
    }

    private _escapeHtml(text: string): string {
        return text.replace(/[&<>"']/g, match => {
            switch (match) {
                case '&': return '&amp;';
                case '<': return '&lt;';
                case '>': return '&gt;';
                case '"': return '&quot;';
                case "'": return '&#39;';
                default: return match;
            }
        });
    }

    private getHtmlForWebview(): string {
        const nonce = crypto.randomBytes(16).toString('base64');
        const config = vscode.workspace.getConfiguration('quell');
        const iconUri = this._view?.webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, 'assets', 'quell-mark.svg')
        );
        const entropyEnabled = config.get<boolean>('enableEntropyScanning', true);
        const customCount = config.get<Array<unknown>>('customPatterns', []).length;
        const totalPatterns = SecretScanner.patternCount + customCount;

        // ─── Findings section ─────────────────────────────
        let findingsHtml = '';
        if (this.scanResults.length > 0) {
            const items = this.scanResults.slice(0, 8).map(f => {
                const htmlEscapedFile = this._escapeHtml(f.file);
                return `
                <div class="finding-item"
                    role="button"
                    tabindex="0"
                    data-quell-command="quell.openFile"
                    data-quell-arg="${htmlEscapedFile}"
                >
                    <span class="finding-file" title="${htmlEscapedFile}">${htmlEscapedFile}</span>
                    <span class="finding-count" title="${f.count} secret(s)">${f.count}</span>
                </div>`;
            }).join('');
            const moreTag = this.scanResults.length > 8
                ? `<div class="finding-more">+${this.scanResults.length - 8} more files</div>` : '';
            findingsHtml = `
                <div class="section">
                    <div class="section-header">
                        <span class="section-title">Findings</span>
                        <span class="badge badge-alert">${this.scanResults.length} files</span>
                    </div>
                    <div class="findings-list">${items}${moreTag}</div>
                </div>`;
        } else if (this.sessionScans > 0) {
            findingsHtml = `
                <div class="section">
                    <div class="section-header">
                        <span class="section-title">Findings</span>
                        <span class="badge badge-safe">No matches</span>
                    </div>
                    <div class="safe-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
                        No matches in scanned files
                    </div>
                </div>`;
        }

        // ─── Clipboard warning ─────────────────────────────
        const clipboardBanner = this._clipboardWarning ? `
            <div class="clipboard-warning">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                <span>Secret in clipboard! Use <kbd>Ctrl+Shift+C</kbd> to safely copy.</span>
            </div>` : '';

        // ─── AI Shield state ──────────────────────────────
        const shieldClass = this._aiShieldActive ? 'shield-on' : 'shield-off';
        const shieldLabel = this._aiShieldActive ? 'ON' : 'OFF';
        const shieldCmd = this._aiShieldActive ? 'quell.disableAiShield' : 'quell.enableAiShield';
        const shieldDesc = this._aiShieldActive
            ? 'Exclusions configured. Tools may still read files via the shell.'
            : 'Add exclusions for supported tools.';
            
        // ─── Auto-Sanitize state ──────────────────────────
        const autoSanitizeEnabled = config.get<boolean>('autoSanitizeClipboard', false);

        // ─── Inbound threat state ─────────────────────────
        // Secrets are the outbound risk; injected instructions are the inbound
        // one. The dashboard shows both so it reflects the whole trust boundary
        // rather than half of it.
        const injectionEnabled = config.get<boolean>('injection.enabled', true);
        const injectionStatus = !injectionEnabled
            ? 'Disabled. Files are not checked for hidden instructions.'
            : this._injectionCritical > 0
                ? `${this._injectionCritical} critical ${this._injectionCritical === 1 ? 'finding' : 'findings'}. Review instructions aimed at your AI.`
                : this._injectionFindings > 0
                    ? `${this._injectionFindings} low-confidence indicator(s). Nothing critical.`
                    : 'Checks open files for hidden instructions.';

        return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <!--
              img-src is deliberately restricted to extension-local resources and
              data: URIs. Allowing arbitrary https: images would hand this webview
              a working outbound channel: an image URL is fetched automatically on
              render, so anything the dashboard displays (file paths, detected
              secret types) could be encoded into a request to a remote host. That
              is the exact mechanism behind the 2025 Copilot image-exfiltration
              disclosures, and a dashboard that lists your secrets is the last
              place that should be reachable.
            -->
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${this._view?.webview.cspSource} data:; style-src 'nonce-${nonce}' ${this._view?.webview.cspSource}; script-src 'nonce-${nonce}'; connect-src 'none'; form-action 'none'; base-uri 'none';">
            <title>Quell</title>
            <style nonce="${nonce}">
                :root {
                    --ink: var(--vscode-foreground);
                    --soft: var(--vscode-descriptionForeground, var(--ink));
                    --water: #52cee3;
                    --alert: #ff969a;
                    --line: var(--vscode-panel-border, color-mix(in srgb, var(--ink) 20%, transparent));
                    --tint: color-mix(in srgb, var(--water) 10%, transparent);
                }
                body.vscode-light, body.vscode-high-contrast-light { --water: #006c80; --alert: #ac292c; }
                * { box-sizing: border-box; }
                body { margin: 0; padding: 0; font: 1em/1.45 var(--vscode-font-family); color: var(--ink); }
                .shell { padding: 14px; container-type: inline-size; }
                .header, .brand, .shield-header, .shield-label-group, .section-header,
                .config-row, .finding-item, .clipboard-warning, .safe-state {
                    display: flex; align-items: center; justify-content: space-between; gap: 8px;
                }
                .header { padding-bottom: 16px; }
                img { width: 40px; display: block; }
                .brand-name, .scan-count { font-size: 1.5em; font-weight: 650; line-height: 1.2; }
                .header-stats { text-align: right; }
                .brand-tag, .scan-label, .shield-desc, .stat-lbl, .finding-more, kbd { color: var(--soft); font-size: .94em; }
                svg { width: 16px; height: 16px; flex: none; }
                button, .finding-item {
                    font: inherit; font-weight: 500; padding: 8px; background: transparent; color: inherit;
                    border: 1px solid var(--line); border-radius: 6px; cursor: pointer;
                    display: flex; align-items: center; gap: 7px; justify-content: center;
                }
                button:hover, .finding-item:hover { background: var(--vscode-list-hoverBackground); border-color: var(--water); }
                :focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
                .btn-cta, .btn-block { width: 100%; justify-content: start; padding: 10px; }
                .btn-cta { background: #51cee2; color: #10232b; font-weight: 650; border-color: transparent; margin-bottom: 7px; }
                .btn-cta:hover { background: #80e1ef; }
                kbd { margin-left: auto; font: .9em var(--vscode-editor-font-family); }
                .btn-cta kbd { color: inherit; }
                .shield-card { padding: 10px 0; } .stacked { border-top: 1px solid var(--line); }
                .shield-title { font-weight: 600; }
                .shield-desc { margin-top: 4px; }
                .toggle-btn, .badge { padding: 3px 9px; font-size: .9em; font-weight: 650; }
                .on, .badge-safe, .val-on, .safe-state, .accent-teal .stat-num { color: var(--water); }
                .on { background: var(--tint); border-color: transparent; }
                .section-divider { margin: 14px 0; border-top: 1px solid var(--line); }
                .section-title { color: var(--soft); font-size: .94em; font-weight: 600; margin: 0 0 8px; }
                .tool-grid, .stats-row { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 7px; }
                .full-width { grid-column: 1 / -1; }
                .danger, .badge-alert, .stat-num-alert, .clipboard-warning, .finding-count { color: var(--alert); }
                .clipboard-warning, .safe-state { justify-content: start; padding: 10px 0; }
                .stat-box { background: var(--tint); border-radius: 6px; padding: 9px 12px; margin-bottom: 14px; }
                .stat-num { font-size: 1.35em; font-weight: 600; }
                .config-row { padding: 4px 0; }
                .finding-item { justify-content: space-between; margin: 5px 0; }
                .finding-file { overflow-wrap: anywhere; }
                @container (max-width: 245px) { button kbd { display: none; } .tool-grid { grid-template-columns: 1fr; } }
                @media (forced-colors: active) { button { border-color: ButtonText; } }
            </style>
        </head>
        <body>
            <div class="shell">

                <!-- ── Header ─────────────────────────── -->
                <div class="header">
                    <div class="brand">
                        <div class="brand-icon">
                            <img src="${iconUri}" alt="Quell">
                        </div>
                        <div>
                            <div class="brand-name">Quell</div>
                            <div class="brand-tag">Local scanner</div>
                        </div>
                    </div>
                    <div class="header-stats">
                        <div class="scan-count">${this.sessionSecrets}</div>
                        <div class="scan-label">Secrets</div>
                    </div>
                </div>

                ${clipboardBanner}

                <!-- ── Primary actions ─────────────────── -->
                <div class="section">
                    <button class="btn-cta" title="Copy selection with secrets securely redacted" data-quell-command="quell.copyRedacted">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        Copy Redacted  <kbd class="kbd-cta">${process.platform === 'darwin' ? '⌘⇧C' : 'Ctrl+Shift+C'}</kbd>
                    </button>
                    <button class="btn-tool btn-block" title="Paste clipboard text with secrets automatically stripped" data-quell-command="quell.sanitizedPaste">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>
                        <span>Sanitized Paste</span>
                        <kbd class="kbd-tool">${process.platform === 'darwin' ? '⌘⇧V' : 'Ctrl+Shift+V'}</kbd>
                    </button>
                </div>

                <div class="section-divider"></div>

                <!-- ── AI Shield card ──────────────────── -->
                <div class="shield-card ${shieldClass}">
                    <div class="shield-header">
                        <div class="shield-label-group">
                            <span class="shield-dot ${this._aiShieldActive ? 'active' : 'inactive'}"></span>
                            <span class="shield-title">AI Indexing Shield</span>
                        </div>
                        <button class="toggle-btn ${this._aiShieldActive ? 'on' : 'off'}"
                            aria-pressed="${this._aiShieldActive ? 'true' : 'false'}"
                            aria-describedby="ai-shield-desc"
                            title="${this._aiShieldActive ? 'Disable AI Indexing Shield' : 'Enable AI Indexing Shield'}"
                            data-quell-command="${shieldCmd}">${shieldLabel}</button>
                    </div>
                    <div class="shield-desc" id="ai-shield-desc">${shieldDesc}</div>
                </div>

                <!-- ── Clipboard Auto-Sanitize card ────── -->
                <div class="shield-card stacked ${autoSanitizeEnabled ? 'shield-on' : 'shield-off'}">
                    <div class="shield-header">
                        <div class="shield-label-group">
                            <span class="shield-dot ${autoSanitizeEnabled ? 'active' : 'inactive'}"></span>
                            <span class="shield-title">Clipboard Auto-Sanitize</span>
                        </div>
                        <button class="toggle-btn ${autoSanitizeEnabled ? 'on' : 'off'}"
                            aria-pressed="${autoSanitizeEnabled ? 'true' : 'false'}"
                            aria-describedby="auto-sanitize-desc"
                            title="${autoSanitizeEnabled ? 'Disable Clipboard Auto-Sanitize' : 'Enable Clipboard Auto-Sanitize'}"
                            data-quell-command="quell.toggleAutoSanitize">${autoSanitizeEnabled ? 'ON' : 'OFF'}</button>
                    </div>
                    <div class="shield-desc" id="auto-sanitize-desc">${autoSanitizeEnabled ? 'Replaces matches while this editor has focus.' : 'Warnings only while this editor has focus.'}</div>
                </div>

                <!-- ── Inbound threat card ─────────────── -->
                <div class="shield-card stacked ${injectionEnabled ? (this._injectionCritical > 0 ? 'shield-off' : 'shield-on') : 'shield-off'}">
                    <div class="shield-header">
                        <div class="shield-label-group">
                            <span class="shield-dot ${injectionEnabled && this._injectionCritical === 0 ? 'active' : 'inactive'}"></span>
                            <span class="shield-title">Prompt Injection Guard</span>
                        </div>
                        <button class="toggle-btn ${injectionEnabled ? 'on' : 'off'}"
                            aria-describedby="injection-desc"
                            title="Scan the workspace for hidden instructions aimed at your AI assistant"
                            data-quell-command="quell.scanForInjection">SCAN</button>
                    </div>
                    <div class="shield-desc" id="injection-desc">${injectionStatus}</div>
                </div>

                <div class="section-divider"></div>

                <!-- ── Tool grid ───────────────────────── -->
                <div class="section">
                    <div class="section-title">Analysis</div>
                    <div class="tool-grid">
                        <button class="btn-tool" title="Scan entire workspace for secrets" data-quell-command="quell.scanWorkspace">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <span>Scan All</span>
                        </button>
                        <button class="btn-tool" title="Redact all secrets in the active file" data-quell-command="quell.redactActiveFile">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
                            <span>Redact File</span>
                        </button>
                        <button class="btn-tool" title="Restore redacted secrets in the active file" data-quell-command="quell.restoreSecrets">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"></path></svg>
                            <span>Restore</span>
                        </button>
                        <button class="btn-tool" title="Show Quell event log" data-quell-command="quell.showLog">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 7 4 4 20 4 20 7"></polyline><line x1="9" y1="20" x2="15" y2="20"></line><line x1="12" y1="4" x2="12" y2="20"></line></svg>
                            <span>Show Log</span>
                        </button>
                        <button class="btn-tool danger full-width" title="Delete all stored secrets from the OS Keychain" data-quell-command="quell.clearVault">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>
                            <span>Clear Vault</span>
                        </button>
                    </div>
                </div>

                <div class="section-divider"></div>

                <!-- ── Session stats ───────────────────── -->
                <div class="section">
                    <div class="section-title">Session</div>
                    <div class="stats-row">
                        <div class="stat-box ${this.sessionScans > 0 ? 'accent-teal' : ''}">
                            <div class="stat-num">${this.sessionScans}</div>
                            <div class="stat-lbl">Scans</div>
                        </div>
                        <div class="stat-box ${this.sessionSecrets > 0 ? 'accent-rose' : ''}">
                            <div class="stat-num${this.sessionSecrets > 0 ? ' stat-num-alert' : ''}">${this.sessionSecrets}</div>
                            <div class="stat-lbl">Secrets</div>
                        </div>
                    </div>
                </div>

                ${findingsHtml}

                <div class="section-divider"></div>

                <!-- ── Engine config ───────────────────── -->
                <div class="section">
                    <div class="section-title">Engine</div>
                    <div class="config-table">
                        <div class="config-row">
                            <span class="config-key">Signatures</span>
                            <span class="config-val">${totalPatterns}</span>
                        </div>
                        <div class="config-row">
                            <span class="config-key">Entropy Scanner</span>
                            <span class="config-val ${entropyEnabled ? 'val-on' : 'val-off'}">${entropyEnabled ? 'Active' : 'Off'}</span>
                        </div>
                    </div>
                </div>

            </div>
            <script nonce="${nonce}">
                const vscode = acquireVsCodeApi();
                function postQuellAction(el) {
                    const command = el.getAttribute('data-quell-command');
                    if (!command) { return; }
                    const arg = el.getAttribute('data-quell-arg');
                    if (arg !== null) {
                        vscode.postMessage({ type: 'action', command: command, args: [arg] });
                    } else {
                        vscode.postMessage({ type: 'action', command: command });
                    }
                }
                document.addEventListener('click', (event) => {
                    if (!(event.target instanceof Element)) { return; }
                    const el = event.target.closest('[data-quell-command]');
                    if (el) { postQuellAction(el); }
                });
                document.addEventListener('keydown', (event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') { return; }
                    if (!(event.target instanceof Element)) { return; }
                    const el = event.target.closest('[data-quell-command]');
                    if (!el || el.tagName === 'BUTTON') { return; }
                    event.preventDefault();
                    postQuellAction(el);
                });
            </script>
        </body>
        </html>`;
    }
}
