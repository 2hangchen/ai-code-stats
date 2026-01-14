import * as vscode from 'vscode';

/**
 * 区间管理器
 * 用于追踪AI生成的代码区间
 */
export class RangeManager {
    private aiRanges: Map<string, vscode.Range[]> = new Map();

    /**
     * 添加AI生成的区间
     */
    addAIRange(uri: string, range: vscode.Range): void {
        const ranges = this.aiRanges.get(uri) || [];
        ranges.push(range);
        this.aiRanges.set(uri, ranges);
    }

    /**
     * 获取文件的AI区间列表
     */
    getAIRanges(uri: string): vscode.Range[] {
        return this.aiRanges.get(uri) || [];
    }

    /**
     * 清除文件的AI区间
     */
    clearAIRanges(uri: string): void {
        this.aiRanges.delete(uri);
    }

    /**
     * 清除所有区间
     */
    clearAll(): void {
        this.aiRanges.clear();
    }
}

