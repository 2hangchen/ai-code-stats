/**
 * LCS (Longest Common Subsequence) 算法实现
 * 用于比对AI生成的行和文件当前内容，找出匹配的行
 */

/**
 * 标准化行内容（用于匹配）
 */
function normalizeLine(line: string): string {
    return line.trim();
}

/**
 * 计算两个字符串数组的LCS，返回匹配的行索引对
 */
export function computeLCS(
    aiLines: string[],
    fileLines: string[]
): {
    matches: Array<{ aiIndex: number; fileIndex: number }>;
    length: number;
} {
    const m = aiLines.length;
    const n = fileLines.length;

    // 如果任一数组为空，返回空结果
    if (m === 0 || n === 0) {
        return { matches: [], length: 0 };
    }

    // 动态规划表
    const dp: number[][] = Array(m + 1)
        .fill(null)
        .map(() => Array(n + 1).fill(0));

    // 计算LCS长度
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const aiLine = normalizeLine(aiLines[i - 1]);
            const fileLine = normalizeLine(fileLines[j - 1]);

            if (aiLine === fileLine) {
                dp[i][j] = dp[i - 1][j - 1] + 1;
            } else {
                dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
            }
        }
    }

    // 回溯找出匹配的行
    const matches: Array<{ aiIndex: number; fileIndex: number }> = [];
    let i = m;
    let j = n;

    while (i > 0 && j > 0) {
        const aiLine = normalizeLine(aiLines[i - 1]);
        const fileLine = normalizeLine(fileLines[j - 1]);

        if (aiLine === fileLine) {
            matches.unshift({ aiIndex: i - 1, fileIndex: j - 1 });
            i--;
            j--;
        } else if (dp[i - 1][j] > dp[i][j - 1]) {
            i--;
        } else {
            j--;
        }
    }

    return { matches, length: dp[m][n] };
}

/**
 * 计算AI生成率
 * @param aiLines AI生成的行内容数组
 * @param fileLines 文件当前所有行内容数组
 * @returns AI生成率（0-100）
 */
export function calculateAIGenerationRate(
    aiLines: string[],
    fileLines: string[]
): number {
    if (fileLines.length === 0) {
        return 0;
    }

    const lcsResult = computeLCS(aiLines, fileLines);
    const matchedCount = lcsResult.matches.length;

    return (matchedCount / fileLines.length) * 100;
}

