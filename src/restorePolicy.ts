import { createHash } from 'node:crypto';

export function documentId(uri: { scheme: string; toString(): string }): string | undefined {
    if (uri.scheme !== 'file' && uri.scheme !== 'vscode-remote') { return undefined; }
    return createHash('sha256').update(uri.toString()).digest('hex');
}

export function needsConfirmation(target: string | undefined, origins: (string | undefined)[]): boolean {
    return !target || origins.some(origin => origin !== target);
}
