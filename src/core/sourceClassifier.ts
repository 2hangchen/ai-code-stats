import * as vscode from 'vscode';
import { SourceType } from './types';

/**
 * 代码来源分类器
 * 用于判断代码是AI生成还是人工编写
 */
export class SourceClassifier {
    private pasteActive: boolean = false;
    private pasteActiveTimeout: NodeJS.Timeout | null = null;

    /**
     * 设置粘贴状态（检测到大段文本粘贴）
     */
    setPasteActive(): void {
        this.pasteActive = true;
        
        // 500ms后重置粘贴状态
        if (this.pasteActiveTimeout) {
            clearTimeout(this.pasteActiveTimeout);
        }
        this.pasteActiveTimeout = setTimeout(() => {
            this.pasteActive = false;
        }, 500);
    }

    /**
     * 分类代码来源
     */
    classify(
        change: vscode.TextDocumentContentChangeEvent,
        event: vscode.TextDocumentChangeEvent
    ): SourceType {
        // 如果是撤销/重做，标记为人工
        if (event.reason === vscode.TextDocumentChangeReason.Undo ||
            event.reason === vscode.TextDocumentChangeReason.Redo) {
            return 'human';
        }

        // 检测是否为人工输入特征
        // 1. 单字符输入（通常是人工打字）
        if (change.text.length === 1 && change.rangeLength === 0) {
            return 'human';
        }

        // 2. 删除操作（通常是人工编辑）
        if (change.rangeLength > 0 && change.text.length === 0) {
            return 'human';
        }

        // 3. 小段文本修改（通常是人工编辑）
        if (change.text.length < 10 && change.rangeLength > 0) {
            return 'human';
        }

        // 检测是否为AI生成特征
        // 1. 大段文本插入（无删除）
        if (change.text.length > 50 && change.rangeLength === 0) {
            return 'ai';
        }

        // 2. 粘贴操作
        if (this.pasteActive) {
            return 'ai';
        }

        // 3. 大段文本替换
        if (change.text.length > 100 && change.rangeLength > 0) {
            return 'ai';
        }

        // 默认标记为unknown，后续会根据上下文判断
        return 'unknown';
    }

    dispose(): void {
        if (this.pasteActiveTimeout) {
            clearTimeout(this.pasteActiveTimeout);
            this.pasteActiveTimeout = null;
        }
    }
}

