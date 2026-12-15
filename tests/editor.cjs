// Run with VS Code --extensionDevelopmentPath and --extensionTestsPath
// in a disposable profile. Only synthetic values enter the test vault.
const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

exports.run = async () => {
    await vscode.extensions.getExtension('Sonofg0tham.quell').activate();
    const sample = 'GITHUB_TOKEN=ghp_' + 'Abc123'.repeat(6);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quell-test-'));
    const file = path.join(dir, 'sample.env');
    fs.writeFileSync(file, sample);
    const doc = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('quell.redactActiveFile');
    assert.match(doc.getText(), /^GITHUB_TOKEN=\{\{SECRET_[a-z0-9]+\}\}$/);
    await vscode.commands.executeCommand('quell.restoreSecrets');
    assert.equal(doc.getText(), sample);
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
    console.log('Quell editor round trip passed');
};
