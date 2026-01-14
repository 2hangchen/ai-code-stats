import * as vscode from 'vscode';
import { DatabaseManager } from '../database/database';
import { AIRateCalculator, AIGenerationRateResult } from '../core/aiRateCalculator';
import { Logger } from '../utils/logger';

/**
 * 统计面板管理器
 */
export class StatsPanel {
    private static currentPanel: StatsPanel | undefined;
    private readonly panel: vscode.WebviewPanel;
    private readonly db: DatabaseManager;
    private readonly rateCalculator: AIRateCalculator;
    private disposables: vscode.Disposable[] = [];

    private constructor(panel: vscode.WebviewPanel, db: DatabaseManager) {
        this.panel = panel;
        this.db = db;
        this.rateCalculator = new AIRateCalculator(db);

        // 设置初始内容
        this.update();

        // 监听面板关闭
        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

        // 处理来自WebView的消息
        this.panel.webview.onDidReceiveMessage(
            async (message) => {
                switch (message.command) {
                    case 'refresh':
                        await this.update();
                        break;
                    case 'export':
                        await this.exportData();
                        break;
                }
            },
            null,
            this.disposables
        );
    }

    /**
     * 创建或显示统计面板
     */
    public static createOrShow(context: vscode.ExtensionContext, db: DatabaseManager): void {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;

        // 如果已经有面板，直接显示
        if (StatsPanel.currentPanel) {
            StatsPanel.currentPanel.panel.reveal(column);
            StatsPanel.currentPanel.update();
            return;
        }

        // 创建新面板
        const panel = vscode.window.createWebviewPanel(
            'aiCodeStats',
            'AI Code Stats',
            column || vscode.ViewColumn.One,
            {
                enableScripts: true,
                localResourceRoots: [
                    vscode.Uri.joinPath(context.extensionUri, 'media')
                ]
            }
        );

        StatsPanel.currentPanel = new StatsPanel(panel, db);
    }

    /**
     * 更新面板内容
     */
    private async update(): Promise<void> {
        try {
            // 获取统计数据
            const overallStats = this.rateCalculator.getOverallStats();
            const fileRates = await this.rateCalculator.calculateAllFilesRate();

            // 生成HTML内容
            const html = this.generateHTML(overallStats, fileRates);
            this.panel.webview.html = html;
        } catch (error) {
            Logger.error('更新统计面板时出错', error);
            this.panel.webview.html = this.generateErrorHTML(error);
        }
    }

    /**
     * 生成HTML内容
     */
    private generateHTML(
        overallStats: { totalAILines: number; totalFiles: number; filesWithAI: number },
        fileRates: AIGenerationRateResult[]
    ): string {
        // 计算总体生成率
        const totalLines = fileRates.reduce((sum, f) => sum + f.totalLines, 0);
        const totalMatchedLines = fileRates.reduce((sum, f) => sum + f.matchedLines, 0);
        const overallRate = totalLines > 0 ? (totalMatchedLines / totalLines) * 100 : 0;

        // 按生成率排序
        const sortedFiles = [...fileRates].sort((a, b) => b.generationRate - a.generationRate);

        return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>AI Code Stats</title>
    <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"></script>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            padding: 20px;
            background: var(--vscode-editor-background);
            color: var(--vscode-editor-foreground);
        }
        .header {
            margin-bottom: 30px;
        }
        h1 {
            font-size: 24px;
            margin-bottom: 10px;
        }
        .stats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 20px;
            margin-bottom: 30px;
        }
        .stat-card {
            background: var(--vscode-sideBar-background);
            border: 1px solid var(--vscode-sideBar-border);
            border-radius: 8px;
            padding: 20px;
            text-align: center;
        }
        .stat-value {
            font-size: 32px;
            font-weight: bold;
            color: var(--vscode-textLink-foreground);
            margin-bottom: 5px;
        }
        .stat-label {
            font-size: 14px;
            color: var(--vscode-descriptionForeground);
        }
        .files-table {
            width: 100%;
            border-collapse: collapse;
            background: var(--vscode-sideBar-background);
            border-radius: 8px;
            overflow: hidden;
        }
        .files-table th,
        .files-table td {
            padding: 12px;
            text-align: left;
            border-bottom: 1px solid var(--vscode-sideBar-border);
        }
        .files-table th {
            background: var(--vscode-list-activeSelectionBackground);
            font-weight: 600;
        }
        .files-table tr:hover {
            background: var(--vscode-list-hoverBackground);
        }
        .rate-bar {
            width: 100%;
            height: 20px;
            background: var(--vscode-progressBar-background);
            border-radius: 10px;
            overflow: hidden;
            position: relative;
        }
        .rate-fill {
            height: 100%;
            background: var(--vscode-progressBar-background);
            transition: width 0.3s ease;
        }
        .rate-text {
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            font-size: 12px;
            font-weight: bold;
            color: var(--vscode-editor-foreground);
        }
        .actions {
            margin-top: 20px;
            display: flex;
            gap: 10px;
        }
        button {
            padding: 8px 16px;
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            border-radius: 4px;
            cursor: pointer;
            font-size: 14px;
        }
        button:hover {
            background: var(--vscode-button-hoverBackground);
        }
        .chart-container {
            margin: 30px 0;
            background: var(--vscode-sideBar-background);
            border: 1px solid var(--vscode-sideBar-border);
            border-radius: 8px;
            padding: 20px;
        }
        .chart-title {
            font-size: 18px;
            font-weight: 600;
            margin-bottom: 15px;
        }
        .chart-wrapper {
            position: relative;
            height: 300px;
        }
    </style>
</head>
<body>
    <div class="header">
        <h1>🤖 AI Code Statistics</h1>
    </div>

    <div class="stats-grid">
        <div class="stat-card">
            <div class="stat-value">${overallStats.totalAILines.toLocaleString()}</div>
            <div class="stat-label">AI生成总行数</div>
        </div>
        <div class="stat-card">
            <div class="stat-value">${overallStats.filesWithAI}</div>
            <div class="stat-label">包含AI代码的文件</div>
        </div>
        <div class="stat-card">
            <div class="stat-value">${overallRate.toFixed(1)}%</div>
            <div class="stat-label">总体AI生成率</div>
        </div>
    </div>

    <h2 style="margin-bottom: 15px;">文件详情</h2>
    <table class="files-table">
        <thead>
            <tr>
                <th>文件路径</th>
                <th>总行数</th>
                <th>AI行数</th>
                <th>匹配行数</th>
                <th>AI生成率</th>
            </tr>
        </thead>
        <tbody>
            ${sortedFiles.map(file => `
                <tr>
                    <td>${this.escapeHtml(file.filePath)}</td>
                    <td>${file.totalLines.toLocaleString()}</td>
                    <td>${file.aiLines.toLocaleString()}</td>
                    <td>${file.matchedLines.toLocaleString()}</td>
                    <td>
                        <div class="rate-bar">
                            <div class="rate-fill" style="width: ${file.generationRate}%; background: ${this.getRateColor(file.generationRate)};"></div>
                            <div class="rate-text">${file.generationRate.toFixed(1)}%</div>
                        </div>
                    </td>
                </tr>
            `).join('')}
        </tbody>
    </table>

    <div class="chart-container">
        <div class="chart-title">📊 AI生成行数分布（Top 10）</div>
        <div class="chart-wrapper">
            <canvas id="lineCountChart"></canvas>
        </div>
    </div>

    <div class="chart-container">
        <div class="chart-title">📈 AI生成率分布（Top 10）</div>
        <div class="chart-wrapper">
            <canvas id="rateChart"></canvas>
        </div>
    </div>

    <div class="actions">
        <button onclick="refresh()">🔄 刷新</button>
        <button onclick="exportData()">📥 导出数据</button>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        
        const fileData = ${JSON.stringify(sortedFiles.slice(0, 10))};
        
        // AI生成行数柱状图
        const lineCountCtx = document.getElementById('lineCountChart').getContext('2d');
        new Chart(lineCountCtx, {
            type: 'bar',
            data: {
                labels: fileData.map(f => f.filePath.split('/').pop() || f.filePath),
                datasets: [{
                    label: 'AI生成行数',
                    data: fileData.map(f => f.aiLines),
                    backgroundColor: 'rgba(54, 162, 235, 0.6)',
                    borderColor: 'rgba(54, 162, 235, 1)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true
                    }
                }
            }
        });
        
        // AI生成率折线图
        const rateCtx = document.getElementById('rateChart').getContext('2d');
        new Chart(rateCtx, {
            type: 'line',
            data: {
                labels: fileData.map(f => f.filePath.split('/').pop() || f.filePath),
                datasets: [{
                    label: 'AI生成率 (%)',
                    data: fileData.map(f => f.generationRate),
                    borderColor: 'rgba(255, 99, 132, 1)',
                    backgroundColor: 'rgba(255, 99, 132, 0.2)',
                    tension: 0.4,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        max: 100
                    }
                }
            }
        });
        
        function refresh() {
            vscode.postMessage({ command: 'refresh' });
        }
        
        function exportData() {
            vscode.postMessage({ command: 'export' });
        }
    </script>
</body>
</html>`;
    }

    /**
     * 生成错误HTML
     */
    private generateErrorHTML(error: unknown): string {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <title>Error</title>
</head>
<body>
    <h1>错误</h1>
    <p>${this.escapeHtml(errorMessage)}</p>
</body>
</html>`;
    }

    /**
     * 转义HTML
     */
    private escapeHtml(text: string): string {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    /**
     * 获取生成率颜色
     */
    private getRateColor(rate: number): string {
        if (rate >= 50) return '#ff6b6b';
        if (rate >= 20) return '#ffa94d';
        return '#51cf66';
    }

    /**
     * 导出数据
     */
    private async exportData(): Promise<void> {
        try {
            const fileRates = await this.rateCalculator.calculateAllFilesRate();
            const overallStats = this.rateCalculator.getOverallStats();

            const data = {
                timestamp: new Date().toISOString(),
                overall: overallStats,
                files: fileRates
            };

            const json = JSON.stringify(data, null, 2);
            const uri = await vscode.window.showSaveDialog({
                defaultUri: vscode.Uri.file('ai-code-stats.json'),
                filters: {
                    'JSON': ['json']
                }
            });

            if (uri) {
                await vscode.workspace.fs.writeFile(
                    uri,
                    new TextEncoder().encode(json)
                );
                vscode.window.showInformationMessage('数据已导出');
            }
        } catch (error) {
            Logger.error('导出数据时出错', error);
            vscode.window.showErrorMessage('导出数据失败');
        }
    }

    /**
     * 释放资源
     */
    public dispose(): void {
        StatsPanel.currentPanel = undefined;
        this.disposables.forEach(d => d.dispose());
    }
}

