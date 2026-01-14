import * as vscode from 'vscode';
import * as path from 'path';
import { SourceClassifier } from './core/sourceClassifier';
import { EventAnalyzer } from './core/eventAnalyzer';
import { RangeManager } from './core/rangeManager';
import { ChangeProcessor } from './core/changeProcessor';
import { DatabaseManager } from './database/database';
import { Logger } from './utils/logger';
import { SourceType } from './core/types';
import { computeLCS } from './utils/lcs';
import { StatsPanel } from './panels/statsPanel';
import { AIStatsTreeDataProvider, AIStatsTreeItem } from './views/aiStatsTreeView';
import { AIStatusBarManager } from './statusBar/aiStatusBar';

/**
 * 验证AI行的行号（使用LCS算法）
 */
async function validateAILines(
    db: DatabaseManager,
    filePath: string,
    filePathAbsolute: string
): Promise<void> {
    try {
        // 1. 获取文件当前内容
        const uri = vscode.Uri.file(filePathAbsolute);
        const fileContent = await vscode.workspace.fs.readFile(uri);
        const currentContent = Buffer.from(fileContent).toString('utf-8');
        const currentLines = currentContent.split(/\r?\n/);

        // 2. 获取数据库中追踪的AI行
        const trackedAILines = db.getTrackedAILines(filePath);

        if (trackedAILines.length === 0) {
            return;
        }

        // 3. 使用LCS算法验证哪些行仍然存在
        const aiLineContents = trackedAILines.map(l => l.line_content);
        const lcsResult = computeLCS(aiLineContents, currentLines);

        // 4. 更新行号（基于LCS匹配结果）
        const matchedSet = new Set(lcsResult.matches.map(m => m.aiIndex));

        for (let i = 0; i < trackedAILines.length; i++) {
            const aiLine = trackedAILines[i];
            const match = lcsResult.matches.find(m => m.aiIndex === i);

            if (match) {
                // 行仍然存在，更新行号为当前文件中的实际行号
                const actualLineNumber = match.fileIndex + 1; // 转换为1-based
                if (actualLineNumber !== aiLine.line_number) {
                    db.updateAILineNumber(aiLine.id, actualLineNumber);
                    Logger.info(
                        `[Validate] 文件 ${filePath}: AI行 ${aiLine.id} 行号从 ${aiLine.line_number} 更新为 ${actualLineNumber}`
                    );
                }
            } else {
                // 行已不存在，标记为未追踪
                db.markAILinesUntracked(filePath, aiLine.line_number, aiLine.line_number);
                Logger.info(`[Validate] 文件 ${filePath}: AI行 ${aiLine.id} 已不存在，标记为未追踪`);
            }
        }
    } catch (error) {
        Logger.error(`验证AI行时出错: ${filePath}`, error);
    }
}

export function activate(context: vscode.ExtensionContext) {
    // 初始化日志
    Logger.initialize();
    Logger.info('AI Code Stats 已激活');

    // 初始化数据库
    const db = new DatabaseManager(context);

    // 初始化核心组件
    const rangeManager = new RangeManager();
    const sourceClassifier = new SourceClassifier();
    const eventAnalyzer = new EventAnalyzer();
    const changeProcessor = new ChangeProcessor(db, sourceClassifier);

    // 初始化视图和状态栏
    const treeDataProvider = new AIStatsTreeDataProvider(db);
    const statusBarManager = new AIStatusBarManager(db);
    
    // 注册树视图
    const treeView = vscode.window.createTreeView('ai-code-stats', {
        treeDataProvider: treeDataProvider,
        showCollapseAll: false
    });

    // 核心：监听文档变更事件
    const documentChangeListener = vscode.workspace.onDidChangeTextDocument(async (event) => {
        const uri = event.document.uri;
        
        // 只处理文件 URI
        if (uri.scheme !== 'file') {
            return;
        }

        const filePath = uri.fsPath;
        const fileName = path.basename(filePath);
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
        const relativePath = workspaceFolder 
            ? path.relative(workspaceFolder.uri.fsPath, filePath)
            : filePath;

        try {
            // 检测粘贴特征：大段文本且无删除（用于来源分类）
            if (event.reason !== vscode.TextDocumentChangeReason.Redo &&
               event.reason !== vscode.TextDocumentChangeReason.Undo) {
                for (const change of event.contentChanges) {
                    if (change.text.length > 50 && change.rangeLength === 0) {
                        sourceClassifier.setPasteActive();
                        break;
                    }
                }
            }

            // 使用 EventAnalyzer 分析事件并更新区间（保留原有功能）
            eventAnalyzer.analyze(event, sourceClassifier, rangeManager);

            // 处理变更并记录到数据库，获取新增的AI代码行数
            const aiLinesAdded = changeProcessor.processChanges(event, relativePath, filePath);

            // 计算并打印变更统计（保留原有日志功能）
            let totalAddedLines = 0;
            let totalDeletedLines = 0;
            let detectedSource: SourceType = 'unknown';

            for (const change of event.contentChanges) {
                const source = sourceClassifier.classify(change, event);
                
                if (source === 'human') {
                    detectedSource = 'human';
                } else if (detectedSource !== 'human') {
                    detectedSource = 'ai';
                }

                const insertedText = change.text;
                const addedLines = insertedText.length === 0 ? 0 : 
                    (insertedText.match(/\n/g) || []).length + (insertedText.endsWith('\n') ? 0 : 1);
                const deletedLines = change.rangeLength > 0 ? 
                    (change.range.end.line - change.range.start.line + (change.range.end.character > 0 ? 1 : 0)) : 0;

                totalAddedLines += addedLines;
                totalDeletedLines += deletedLines;
            }

            // 打印变更统计信息
            const sourceLabel = detectedSource === 'human' 
                ? '👤 人工编写' 
                : '🤖 Cursor AI Agent';

            Logger.info('\n' + '='.repeat(80));
            Logger.info(`📄 文件：${fileName}`);
            Logger.info(`📁 路径：${relativePath}`);
            Logger.info(`🔍 来源：${sourceLabel}`);
            Logger.info(`➕ 新增行数：${totalAddedLines}`);
            Logger.info(`➖ 删除行数：${totalDeletedLines}`);
            Logger.info('='.repeat(80) + '\n');

            // 如果有AI代码生成，显示动画效果
            if (aiLinesAdded > 0) {
                statusBarManager.showAIGenerationAnimation(filePath, aiLinesAdded);
                // 刷新树视图
                treeDataProvider.refresh();
            } else {
                // 更新状态栏（不显示动画）
                statusBarManager.updateStatusBar();
            }

        } catch (error) {
            Logger.error(`处理文件变更时出错: ${filePath}`, error);
        }
    });

    // 监听文件保存事件，验证AI行
    const documentSaveListener = vscode.workspace.onDidSaveTextDocument(async (document) => {
        const uri = document.uri;
        
        if (uri.scheme !== 'file') {
            return;
        }

        const filePath = uri.fsPath;
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
        const relativePath = workspaceFolder 
            ? path.relative(workspaceFolder.uri.fsPath, filePath)
            : filePath;

        try {
            await validateAILines(db, relativePath, filePath);
        } catch (error) {
            Logger.error(`验证AI行时出错: ${filePath}`, error);
        }
    });

    // 注册所有监听器
    context.subscriptions.push(
        documentChangeListener,
        documentSaveListener,
        { 
            dispose: () => {
                db.close();
                sourceClassifier.dispose();
                statusBarManager.dispose();
                Logger.dispose();
            }
        }
    );

    // 注册命令
    const showStatsCommand = vscode.commands.registerCommand(
        'ai-code-stats.showStats',
        () => {
            StatsPanel.createOrShow(context, db);
        }
    );

    const refreshStatsCommand = vscode.commands.registerCommand(
        'ai-code-stats.refreshStats',
        () => {
            treeDataProvider.refresh();
            statusBarManager.refresh();
            vscode.window.showInformationMessage('AI代码统计已刷新');
        }
    );

    context.subscriptions.push(
        showStatsCommand,
        refreshStatsCommand,
        treeView,
        statusBarManager
    );

    // 显示激活消息
    vscode.window.showInformationMessage('✅ AI Code Stats 已激活！');
    Logger.info('AI Code Stats 扩展已成功激活');
}

export function deactivate() {
    Logger.info('AI Code Stats 已停用');
    Logger.dispose();
}