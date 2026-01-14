import * as vscode from 'vscode';

/**
 * 日志工具类
 */
export class Logger {
    private static outputChannel: vscode.OutputChannel | null = null;

    static initialize(): void {
        if (!this.outputChannel) {
            this.outputChannel = vscode.window.createOutputChannel('AI Code Stats');
        }
    }

    static info(message: string): void {
        if (this.outputChannel) {
            this.outputChannel.appendLine(`[INFO] ${message}`);
        }
        console.log(message);
    }

    static error(message: string, error?: unknown): void {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const fullMessage = `[ERROR] ${message}${errorMessage ? `: ${errorMessage}` : ''}`;
        
        if (this.outputChannel) {
            this.outputChannel.appendLine(fullMessage);
            if (error instanceof Error && error.stack) {
                this.outputChannel.appendLine(error.stack);
            }
        }
        console.error(fullMessage, error);
    }

    static warn(message: string): void {
        if (this.outputChannel) {
            this.outputChannel.appendLine(`[WARN] ${message}`);
        }
        console.warn(message);
    }

    static dispose(): void {
        if (this.outputChannel) {
            this.outputChannel.dispose();
            this.outputChannel = null;
        }
    }

    static show(): void {
        if (this.outputChannel) {
            this.outputChannel.show();
        }
    }
}

