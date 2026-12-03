/**
 * cpu-state.js
 *
 * CPU内部の状態（データ）だけをまとめたファイルです。
 * ここでは「計算のしかた」は一切書かず、
 * 「どんなデータをCPUが持っているか」だけを定義します。
 */

// プログラムメモリ・データメモリの行数（既定値）
// 元の模型計算機の仕様に合わせて、どちらも0〜9番地の10行です。
// 将来的に行数を増やしたくなった場合は、この定数を変更するか、
// createCPUState() 呼び出し時に引数で行数を指定してください。
const DEFAULT_PROGRAM_MEMORY_SIZE = 10; // 0〜9番地
const DEFAULT_DATA_MEMORY_SIZE = 10;    // 0〜9番地

/**
 * CPU状態オブジェクトを新しく作成します。
 *
 * - registerA / registerB : 汎用レジスタ（数値を1つだけ保持する）
 * - programCounter        : 次に実行する命令が入っている番地
 * - programMemory         : 命令を格納する配列
 *                             （命令オブジェクト、または未使用を表す null）
 * - dataMemory             : データ（数値）を格納する配列
 *
 * @param {number} programMemorySize プログラムメモリの行数
 * @param {number} dataMemorySize    データメモリの行数
 * @returns {object} 初期化されたCPU状態オブジェクト
 */
function createCPUState(
    programMemorySize = DEFAULT_PROGRAM_MEMORY_SIZE,
    dataMemorySize = DEFAULT_DATA_MEMORY_SIZE
) {
    return {
        registerA: 0,
        registerB: 0,
        programCounter: 0,
        programMemory: new Array(programMemorySize).fill(null),
        dataMemory: new Array(dataMemorySize).fill(0),
    };
}
