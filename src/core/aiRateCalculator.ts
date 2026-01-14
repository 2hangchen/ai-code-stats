import * as vscode from 'vscode';
import { DatabaseManager } from '../database/database';
import { calculateAIGenerationRate } from '../utils/lcs';
import { Logger } from '../utils/logger';

/**
 * AI生成率计算结果
 */
export interface AIGenerationRateResult {
    filePath: string;
    totalLines: number;
    aiLines: number;
    matchedLines: number;
    generationRate: number; // 0-100
}

/**
 * AI生成率计算器
 */
export class AIRateCalculator {
    constructor(private db: DatabaseManager) {}

    /**
     * 计算单个文件的AI生成率
     */
    async calculateFileRate(
        filePath: string,
        filePathAbsolute: string
    ): Promise<AIGenerationRateResult | null> {
        try {
            // 1. 获取文件当前内容
            const uri = vscode.Uri.file(filePathAbsolute);
            const fileContent = await vscode.workspace.fs.readFile(uri);
            const currentContent = Buffer.from(fileContent).toString('utf-8');
            const currentLines = currentContent.split(/\r?\n/);
            const totalLines = currentLines.length;

            // 2. 获取该文件所有追踪中的AI生成行
            const trackedAILines = this.db.getTrackedAILines(filePath);

            if (trackedAILines.length === 0) {
                return {
                    filePath,
                    totalLines,
                    aiLines: 0,
                    matchedLines: 0,
                    generationRate: 0
                };
            }

            // 3. 执行LCS比对计算AI生成率
            const aiLineContents = trackedAILines.map(l => l.line_content);
            const generationRate = calculateAIGenerationRate(aiLineContents, currentLines);

            // 4. 计算匹配的行数
            const { computeLCS } = await import('../utils/lcs');
            const lcsResult = computeLCS(aiLineContents, currentLines);
            const matchedLines = lcsResult.matches.length;

            return {
                filePath,
                totalLines,
                aiLines: trackedAILines.length,
                matchedLines,
                generationRate
            };
        } catch (error) {
            Logger.error(`计算AI生成率时出错: ${filePath}`, error);
            return null;
        }
    }

    /**
     * 计算所有文件的AI生成率
     */
    async calculateAllFilesRate(): Promise<AIGenerationRateResult[]> {
        const results: AIGenerationRateResult[] = [];
        const fileStats = this.db.getAILineCountByFile();

        for (const stat of fileStats) {
            // 需要找到文件的绝对路径
            // 这里先尝试从工作区查找
            const workspaceFolders = vscode.workspace.workspaceFolders;
            if (workspaceFolders && workspaceFolders.length > 0) {
                const absolutePath = vscode.Uri.joinPath(
                    workspaceFolders[0].uri,
                    stat.file_path
                ).fsPath;

                const result = await this.calculateFileRate(stat.file_path, absolutePath);
                if (result) {
                    results.push(result);
                }
            }
        }

        return results;
    }

    /**
     * 获取总体统计
     */
    getOverallStats(): {
        totalAILines: number;
        totalFiles: number;
        filesWithAI: number;
    } {
        const totalAILines = this.db.getAILineCount();
        const fileStats = this.db.getAILineCountByFile();
        const filesWithAI = fileStats.length;

        // 需要统计总文件数（这里简化处理，只统计有AI代码的文件）
        return {
            totalAILines,
            totalFiles: filesWithAI, // 简化：只统计有AI代码的文件
            filesWithAI
        };
    }
}

