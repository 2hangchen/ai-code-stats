import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import Database from 'better-sqlite3';
import { Logger } from '../utils/logger';

/**
 * 数据库管理器
 */
export class DatabaseManager {
    private db: Database.Database | null = null;
    private dbPath: string;

    constructor(context: vscode.ExtensionContext) {
        // 确保存储目录存在
        const storagePath = context.globalStoragePath;
        if (!fs.existsSync(storagePath)) {
            fs.mkdirSync(storagePath, { recursive: true });
        }

        this.dbPath = path.join(storagePath, 'ai-code-stats.db');
        this.initialize();
    }

    /**
     * 初始化数据库
     */
    private initialize(): void {
        try {
            this.db = new Database(this.dbPath);
            this.db.pragma('foreign_keys = ON');
            this.createTables();
            Logger.info('数据库初始化成功');
        } catch (error) {
            Logger.error('数据库初始化失败', error);
            throw error;
        }
    }

    /**
     * 创建数据库表
     */
    private createTables(): void {
        if (!this.db) return;

        // 文件变更记录表
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS file_changes (
                id TEXT PRIMARY KEY,
                file_path TEXT NOT NULL,
                file_path_absolute TEXT NOT NULL,
                change_type TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_file_changes_file_path ON file_changes(file_path);
            CREATE INDEX IF NOT EXISTS idx_file_changes_timestamp ON file_changes(timestamp);
        `);

        // AI生成代码行记录表
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS ai_code_lines (
                id TEXT PRIMARY KEY,
                change_id TEXT NOT NULL,
                file_path TEXT NOT NULL,
                line_number INTEGER NOT NULL,
                line_content TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                is_tracked INTEGER DEFAULT 1,
                FOREIGN KEY (change_id) REFERENCES file_changes(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_ai_code_lines_change_id ON ai_code_lines(change_id);
            CREATE INDEX IF NOT EXISTS idx_ai_code_lines_file_path ON ai_code_lines(file_path);
            CREATE INDEX IF NOT EXISTS idx_ai_code_lines_line_number ON ai_code_lines(file_path, line_number);
            CREATE INDEX IF NOT EXISTS idx_ai_code_lines_is_tracked ON ai_code_lines(file_path, is_tracked);
        `);

        // 文件行号映射表
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS line_mappings (
                id TEXT PRIMARY KEY,
                file_path TEXT NOT NULL,
                change_id TEXT NOT NULL,
                original_line_id TEXT,
                line_number_before INTEGER,
                line_number_after INTEGER,
                line_content TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                FOREIGN KEY (change_id) REFERENCES file_changes(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_line_mappings_file_path ON line_mappings(file_path);
            CREATE INDEX IF NOT EXISTS idx_line_mappings_change_id ON line_mappings(change_id);
        `);
    }

    /**
     * 记录文件变更
     */
    recordFileChange(
        changeId: string,
        filePath: string,
        filePathAbsolute: string,
        changeType: 'insert' | 'delete' | 'modify',
        timestamp: number
    ): void {
        if (!this.db) return;

        const stmt = this.db.prepare(`
            INSERT INTO file_changes (id, file_path, file_path_absolute, change_type, timestamp)
            VALUES (?, ?, ?, ?, ?)
        `);
        stmt.run(changeId, filePath, filePathAbsolute, changeType, timestamp);
    }

    /**
     * 记录AI生成的代码行
     */
    recordAICodeLine(
        id: string,
        changeId: string,
        filePath: string,
        lineNumber: number,
        lineContent: string,
        timestamp: number
    ): void {
        if (!this.db) return;

        const stmt = this.db.prepare(`
            INSERT INTO ai_code_lines (id, change_id, file_path, line_number, line_content, timestamp, is_tracked)
            VALUES (?, ?, ?, ?, ?, ?, 1)
        `);
        stmt.run(id, changeId, filePath, lineNumber, lineContent, timestamp);
    }

    /**
     * 标记AI行未追踪（被删除或覆盖）
     */
    markAILinesUntracked(filePath: string, startLine: number, endLine: number): void {
        if (!this.db) return;

        const stmt = this.db.prepare(`
            UPDATE ai_code_lines
            SET is_tracked = 0
            WHERE file_path = ? AND is_tracked = 1 AND line_number >= ? AND line_number <= ?
        `);
        stmt.run(filePath, startLine, endLine);
    }

    /**
     * 更新AI行的行号（用于处理插入/删除导致的行号变化）
     * @param filePath 文件路径
     * @param afterLine 变更位置之后的行号（1-based，不包含该行）
     * @param offset 行号偏移量（正数表示后移，负数表示前移）
     */
    updateAILineNumbers(filePath: string, afterLine: number, offset: number): void {
        if (!this.db || offset === 0) return;

        const stmt = this.db.prepare(`
            UPDATE ai_code_lines
            SET line_number = line_number + ?
            WHERE file_path = ? AND is_tracked = 1 AND line_number >= ?
        `);
        stmt.run(offset, filePath, afterLine);
    }

    /**
     * 更新单个AI行的行号
     */
    updateAILineNumber(lineId: string, newLineNumber: number): void {
        if (!this.db) return;

        const stmt = this.db.prepare(`
            UPDATE ai_code_lines
            SET line_number = ?
            WHERE id = ? AND is_tracked = 1
        `);
        stmt.run(newLineNumber, lineId);
    }

    /**
     * 获取文件的所有追踪中的AI行
     */
    getTrackedAILines(filePath: string): Array<{ id: string; line_number: number; line_content: string }> {
        if (!this.db) return [];

        const stmt = this.db.prepare(`
            SELECT id, line_number, line_content
            FROM ai_code_lines
            WHERE file_path = ? AND is_tracked = 1
            ORDER BY line_number
        `);
        return stmt.all(filePath) as Array<{ id: string; line_number: number; line_content: string }>;
    }

    /**
     * 获取文件的AI生成行数统计
     */
    getAILineCount(filePath?: string): number {
        if (!this.db) return 0;

        if (filePath) {
            const stmt = this.db.prepare(`
                SELECT COUNT(*) as count
                FROM ai_code_lines
                WHERE file_path = ? AND is_tracked = 1
            `);
            const result = stmt.get(filePath) as { count: number };
            return result.count;
        } else {
            const stmt = this.db.prepare(`
                SELECT COUNT(*) as count
                FROM ai_code_lines
                WHERE is_tracked = 1
            `);
            const result = stmt.get() as { count: number };
            return result.count;
        }
    }

    /**
     * 获取所有文件的AI生成行数统计
     */
    getAILineCountByFile(): Array<{ file_path: string; file_path_absolute: string; count: number }> {
        if (!this.db) return [];

        // 通过JOIN获取绝对路径
        const stmt = this.db.prepare(`
            SELECT 
                acl.file_path,
                COALESCE(MAX(fc.file_path_absolute), acl.file_path) as file_path_absolute,
                COUNT(*) as count
            FROM ai_code_lines acl
            LEFT JOIN file_changes fc ON acl.change_id = fc.id
            WHERE acl.is_tracked = 1
            GROUP BY acl.file_path
            ORDER BY count DESC
        `);
        return stmt.all() as Array<{ file_path: string; file_path_absolute: string; count: number }>;
    }

    /**
     * 记录行号映射（用于追踪历史）
     */
    recordLineMapping(
        id: string,
        filePath: string,
        changeId: string,
        originalLineId: string | null,
        lineNumberBefore: number | null,
        lineNumberAfter: number | null,
        lineContent: string,
        timestamp: number
    ): void {
        if (!this.db) return;

        const stmt = this.db.prepare(`
            INSERT INTO line_mappings (
                id, file_path, change_id, original_line_id,
                line_number_before, line_number_after, line_content, timestamp
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        stmt.run(
            id,
            filePath,
            changeId,
            originalLineId,
            lineNumberBefore,
            lineNumberAfter,
            lineContent,
            timestamp
        );
    }

    /**
     * 关闭数据库连接
     */
    close(): void {
        if (this.db) {
            this.db.close();
            this.db = null;
            Logger.info('数据库连接已关闭');
        }
    }
}

