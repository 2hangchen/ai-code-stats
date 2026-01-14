import * as vscode from 'vscode';
import * as path from 'path';
import { DatabaseManager } from '../database/database';

/**
 * AI代码状态栏管理器
 */
export class AIStatusBarManager {
    private statusBarItem: vscode.StatusBarItem;
    private animationTimer: NodeJS.Timeout | null = null;
    private animationFrames: string[] = ['⚡', '✨', '🌟', '💫', '⭐'];
    private currentFrameIndex: number = 0;
    private isAnimating: boolean = false;

    constructor(private db: DatabaseManager) {
        // 创建状态栏项，优先级设为1000（显示在右侧）
        this.statusBarItem = vscode.window.createStatusBarItem(
            vscode.StatusBarAlignment.Right,
            1000
        );
        this.statusBarItem.command = 'ai-code-stats.showStats';
        this.updateStatusBar();
    }

    /**
     * 显示AI代码生成动画效果
     */
    showAIGenerationAnimation(filePath: string, lineCount: number): void {
        const fileName = path.basename(filePath);
        
        // 停止之前的动画
        if (this.animationTimer) {
            clearInterval(this.animationTimer);
        }

        this.isAnimating = true;
        this.currentFrameIndex = 0;

        // 动画持续时间：3秒
        const animationDuration = 3000;
        const frameInterval = 150; // 每150ms切换一帧
        const totalFrames = Math.floor(animationDuration / frameInterval);

        let frameCount = 0;

        this.animationTimer = setInterval(() => {
            const frame = this.animationFrames[this.currentFrameIndex];
            this.statusBarItem.text = `${frame} AI生成: ${fileName} (+${lineCount}行)`;
            this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.prominentBackground');
            this.statusBarItem.show();

            this.currentFrameIndex = (this.currentFrameIndex + 1) % this.animationFrames.length;
            frameCount++;

            if (frameCount >= totalFrames) {
                this.stopAnimation();
            }
        }, frameInterval);
    }

    /**
     * 停止动画
     */
    private stopAnimation(): void {
        if (this.animationTimer) {
            clearInterval(this.animationTimer);
            this.animationTimer = null;
        }
        this.isAnimating = false;
        this.updateStatusBar();
    }

    /**
     * 更新状态栏显示
     */
    updateStatusBar(): void {
        if (this.isAnimating) {
            return; // 动画中不更新
        }

        const totalLines = this.db.getAILineCount();
        const fileStats = this.db.getAILineCountByFile();

        if (totalLines > 0) {
            this.statusBarItem.text = `$(robot) AI代码: ${totalLines}行 (${fileStats.length}个文件)`;
            this.statusBarItem.tooltip = `AI代码统计\n总计: ${totalLines} 行\n文件数: ${fileStats.length}`;
            this.statusBarItem.backgroundColor = undefined;
            this.statusBarItem.show();
        } else {
            this.statusBarItem.text = `$(robot) AI代码: 0行`;
            this.statusBarItem.tooltip = 'AI代码统计 - 暂无AI代码生成';
            this.statusBarItem.backgroundColor = undefined;
            this.statusBarItem.show();
        }
    }

    /**
     * 刷新状态栏
     */
    refresh(): void {
        this.updateStatusBar();
    }

    /**
     * 销毁状态栏项
     */
    dispose(): void {
        if (this.animationTimer) {
            clearInterval(this.animationTimer);
        }
        this.statusBarItem.dispose();
    }
}

