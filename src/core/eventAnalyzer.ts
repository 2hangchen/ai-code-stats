import * as vscode from 'vscode';
import { SourceClassifier } from './sourceClassifier';
import { RangeManager } from './rangeManager';

/**
 * 事件分析器
 * 分析文档变更事件，更新AI区间
 */
export class EventAnalyzer {
    /**
     * 分析文档变更事件
     */
    analyze(
        event: vscode.TextDocumentChangeEvent,
        sourceClassifier: SourceClassifier,
        rangeManager: RangeManager
    ): void {
        const uri = event.document.uri.toString();

        for (const change of event.contentChanges) {
            const source = sourceClassifier.classify(change, event);
            
            // 如果是AI生成的代码，记录区间
            if (source === 'ai' && change.text.length > 0) {
                const range = new vscode.Range(
                    change.range.start,
                    new vscode.Position(
                        change.range.start.line + this.countLines(change.text) - 1,
                        change.range.end.character
                    )
                );
                rangeManager.addAIRange(uri, range);
            }
        }
    }

    /**
     * 计算文本中的行数
     */
    private countLines(text: string): number {
        if (text.length === 0) return 0;
        const lineCount = (text.match(/\n/g) || []).length;
        return text.endsWith('\n') ? lineCount : lineCount + 1;
    }
}

