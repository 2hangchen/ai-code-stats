import * as vscode from 'vscode';
import { DatabaseManager } from '../database/database';
import { SourceClassifier } from './sourceClassifier';
import { SourceType } from './types';
import { Logger } from '../utils/logger';

/**
 * 变更处理器
 * 负责处理文件变更，记录到数据库
 */
export class ChangeProcessor {
    constructor(
        private db: DatabaseManager,
        private sourceClassifier: SourceClassifier
    ) {}

    /**
     * 生成UUID
     */
    private generateUUID(): string {
        return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * 计算文本中的行数
     */
    private countLines(text: string): number {
        if (text.length === 0) return 0;
        const lineCount = (text.match(/\n/g) || []).length;
        return text.endsWith('\n') ? lineCount : lineCount + 1;
    }

    /**
     * 将文本按行分割
     */
    private splitLines(text: string): string[] {
        if (text.length === 0) return [];
        const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text;
        return trimmed.split('\n');
    }

    /**
     * 确定变更类型
     */
    private determineChangeType(change: vscode.TextDocumentContentChangeEvent): 'insert' | 'delete' | 'modify' {
        if (change.rangeLength === 0 && change.text.length > 0) {
            return 'insert';
        } else if (change.rangeLength > 0 && change.text.length === 0) {
            return 'delete';
        } else {
            return 'modify';
        }
    }

    /**
     * 处理文件变更事件
     * @returns 返回本次变更中新增的AI代码行数
     */
    processChanges(
        event: vscode.TextDocumentChangeEvent,
        filePath: string,
        filePathAbsolute: string
    ): number {
        const changes = event.contentChanges;
        if (changes.length === 0) {
            return 0;
        }

        // 按变更位置从后往前排序（避免行号冲突）
        const sortedChanges = [...changes].sort(
            (a, b) => b.rangeOffset - a.rangeOffset
        );

        const timestamp = Date.now();
        let totalAILinesAdded = 0;

        // 处理每个变更
        for (const change of sortedChanges) {
            const changeId = this.generateUUID();
            const changeType = this.determineChangeType(change);
            const source = this.sourceClassifier.classify(change, event);

            // 记录文件变更事件
            this.db.recordFileChange(
                changeId,
                filePath,
                filePathAbsolute,
                changeType,
                timestamp
            );

            // 根据变更类型处理
            let aiLinesAdded = 0;
            if (changeType === 'insert') {
                aiLinesAdded = this.handleInsertChange(change, filePath, changeId, source, timestamp);
            } else if (changeType === 'delete') {
                this.handleDeleteChange(change, filePath, changeId);
            } else if (changeType === 'modify') {
                aiLinesAdded = this.handleModifyChange(change, filePath, changeId, source, timestamp);
            }
            totalAILinesAdded += aiLinesAdded;
        }

        return totalAILinesAdded;
    }

    /**
     * 处理插入操作
     * @returns 返回新增的AI代码行数
     */
    private handleInsertChange(
        change: vscode.TextDocumentContentChangeEvent,
        filePath: string,
        changeId: string,
        source: SourceType,
        timestamp: number
    ): number {
        // 只记录AI生成的行（根据文档要求，不记录unknown）
        if (source !== 'ai') {
            return 0;
        }

        const insertStartLine = change.range.start.line; // 0-based
        const newLines = this.splitLines(change.text);
        const insertedLineCount = newLines.length;

        if (insertedLineCount === 0) {
            return 0;
        }

        // 先更新后续行的行号（行号后移），避免行号冲突
        // insertStartLine + 1 是插入位置之后的第一行（1-based）
        this.db.updateAILineNumbers(filePath, insertStartLine + 1, insertedLineCount);

        // 记录新增的AI行
        for (let i = 0; i < newLines.length; i++) {
            const lineNumber = insertStartLine + i + 1; // 转换为1-based
            const lineId = this.generateUUID();
            
            this.db.recordAICodeLine(
                lineId,
                changeId,
                filePath,
                lineNumber,
                newLines[i],
                timestamp
            );
        }

        Logger.info(`[Insert] 文件 ${filePath}: 插入 ${insertedLineCount} 行AI代码，起始行号 ${insertStartLine + 1}`);
        return insertedLineCount;
    }

    /**
     * 处理删除操作
     */
    private handleDeleteChange(
        change: vscode.TextDocumentContentChangeEvent,
        filePath: string,
        changeId: string
    ): void {
        const deleteStartLine = change.range.start.line; // 0-based
        const deleteEndLine = change.range.end.line; // 0-based
        
        // 计算删除的行数
        let deletedLineCount = deleteEndLine - deleteStartLine;
        if (change.range.end.character > 0 || deleteEndLine > deleteStartLine) {
            // 如果结束位置有字符，或者跨越多行，需要计算实际删除的行数
            deletedLineCount = deleteEndLine - deleteStartLine;
            if (change.range.end.character > 0 || deleteEndLine === deleteStartLine) {
                deletedLineCount += 1;
            }
        }

        if (deletedLineCount === 0) {
            return;
        }

        const startLine1Based = deleteStartLine + 1;
        const endLine1Based = deleteStartLine + deletedLineCount;

        // 标记被删除的AI行
        this.db.markAILinesUntracked(filePath, startLine1Based, endLine1Based);

        // 更新后续行的行号（行号前移）
        // endLine1Based + 1 是删除范围之后的第一行
        this.db.updateAILineNumbers(filePath, endLine1Based + 1, -deletedLineCount);

        Logger.info(`[Delete] 文件 ${filePath}: 删除第 ${startLine1Based}-${endLine1Based} 行，共 ${deletedLineCount} 行`);
    }

    /**
     * 处理修改操作（删除+插入的组合）
     * @returns 返回新增的AI代码行数
     */
    private handleModifyChange(
        change: vscode.TextDocumentContentChangeEvent,
        filePath: string,
        changeId: string,
        source: SourceType,
        timestamp: number
    ): number {
        const modifyStartLine = change.range.start.line; // 0-based
        const modifyEndLine = change.range.end.line; // 0-based

        // 计算删除的行数
        let deletedLineCount = modifyEndLine - modifyStartLine;
        if (change.range.end.character > 0 || modifyEndLine > modifyStartLine) {
            deletedLineCount = modifyEndLine - modifyStartLine;
            if (change.range.end.character > 0 || modifyEndLine === modifyStartLine) {
                deletedLineCount += 1;
            }
        }

        const insertedLineCount = this.countLines(change.text);
        const startLine1Based = modifyStartLine + 1;
        const endLine1Based = modifyStartLine + deletedLineCount;

        // 1. 标记被修改的AI行（视为删除）
        if (deletedLineCount > 0) {
            this.db.markAILinesUntracked(filePath, startLine1Based, endLine1Based);
        }

        // 2. 如果新插入的内容是AI生成的，记录新行（只记录AI，不记录unknown）
        let aiLinesAdded = 0;
        if (source === 'ai' && insertedLineCount > 0) {
            const newLines = this.splitLines(change.text);
            for (let i = 0; i < newLines.length; i++) {
                const lineNumber = modifyStartLine + i + 1; // 转换为1-based
                const lineId = this.generateUUID();
                
                this.db.recordAICodeLine(
                    lineId,
                    changeId,
                    filePath,
                    lineNumber,
                    newLines[i],
                    timestamp
                );
            }
            aiLinesAdded = newLines.length;
        }

        // 3. 更新后续行的行号
        const lineOffset = insertedLineCount - deletedLineCount;
        if (lineOffset !== 0) {
            // endLine1Based + 1 是修改范围之后的第一行
            this.db.updateAILineNumbers(filePath, endLine1Based + 1, lineOffset);
        }

        Logger.info(`[Modify] 文件 ${filePath}: 修改第 ${startLine1Based}-${endLine1Based} 行，删除 ${deletedLineCount} 行，插入 ${insertedLineCount} 行`);
        return aiLinesAdded;
    }
}

