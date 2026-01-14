import * as vscode from 'vscode';
import * as path from 'path';
import { DatabaseManager } from '../database/database';

/**
 * AI代码统计树视图项
 */
export class AIStatsTreeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly filePath?: string,
        public readonly lineCount?: number
    ) {
        super(label, collapsibleState);

        if (filePath && lineCount !== undefined) {
            this.tooltip = `${filePath}\nAI生成行数: ${lineCount}`;
            this.description = `${lineCount} 行`;
            this.contextValue = 'aiStatsFile';
            this.iconPath = new vscode.ThemeIcon('file-code');
            this.command = {
                command: 'vscode.open',
                title: '打开文件',
                arguments: [vscode.Uri.file(filePath)]
            };
        } else {
            this.iconPath = new vscode.ThemeIcon('folder');
        }
    }
}

/**
 * AI代码统计树视图数据提供者
 */
export class AIStatsTreeDataProvider implements vscode.TreeDataProvider<AIStatsTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<AIStatsTreeItem | undefined | null | void> = new vscode.EventEmitter<AIStatsTreeItem | undefined | null | void>();
    readonly onDidChangeTreeData: vscode.Event<AIStatsTreeItem | undefined | null | void> = this._onDidChangeTreeData.event;

    constructor(private db: DatabaseManager) {}

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: AIStatsTreeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: AIStatsTreeItem): Thenable<AIStatsTreeItem[]> {
        if (!element) {
            // 根节点：显示所有文件的统计
            return this.getFileStats();
        }
        return Promise.resolve([]);
    }

    private async getFileStats(): Promise<AIStatsTreeItem[]> {
        const stats = this.db.getAILineCountByFile();
        
        if (stats.length === 0) {
            return [new AIStatsTreeItem('暂无AI代码生成', vscode.TreeItemCollapsibleState.None)];
        }

        // 按行数排序，取前20个文件
        const topFiles = stats.slice(0, 20);
        const totalLines = stats.reduce((sum, item) => sum + item.count, 0);

        const items: AIStatsTreeItem[] = [
            new AIStatsTreeItem(
                `总计: ${totalLines} 行`,
                vscode.TreeItemCollapsibleState.None
            )
        ];

        // 添加文件项
        for (const stat of topFiles) {
            // 使用绝对路径（如果可用），否则尝试从相对路径构建
            let absolutePath = stat.file_path_absolute || stat.file_path;
            const workspaceFolders = vscode.workspace.workspaceFolders;
            
            // 如果绝对路径不存在或无效，尝试从相对路径构建
            if (!path.isAbsolute(absolutePath) && workspaceFolders && workspaceFolders.length > 0) {
                absolutePath = path.join(workspaceFolders[0].uri.fsPath, stat.file_path);
            }

            const fileName = path.basename(stat.file_path);
            items.push(
                new AIStatsTreeItem(
                    fileName,
                    vscode.TreeItemCollapsibleState.None,
                    absolutePath,
                    stat.count
                )
            );
        }

        return items;
    }
}

