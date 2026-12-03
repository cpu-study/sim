/**
 * control-unit.js
 *
 * 制御装置（Control Unit）です。
 * プログラムメモリから命令を1つずつ取り出し（フェッチ）、
 * 命令の種類を判断し（デコード）、
 * 実際にCPU状態・出力装置の状態を書き換える（実行）役割を持ちます。
 *
 * このファイルは cpu-state.js / output-device-state.js / input-device-state.js /
 * alu.js の内容（createCPUState, createOutputDeviceState,
 * createInputDeviceState・hasNextInputValue・consumeInputValue, alu）を
 * 前提にしています。<script>タグの読み込み順は
 *   cpu-state.js → output-device-state.js → input-device-state.js → alu.js → control-unit.js
 * です。
 */

// 無限ループ対策：実行ステップ数の既定上限。
// JUMP_Z / JUMP_NZ の書き方次第では無限ループするプログラムを
// 作れてしまうため、ブラウザが固まらないようにする安全装置です。
// 将来上限を変えたい場合は、この定数を変更するか、
// run() 呼び出し時に第3引数(maxSteps)で指定してください。
const DEFAULT_MAX_STEPS = 1000;

/**
 * プログラムの実行が終了しているかどうかを判定します。
 *
 * 次のいずれかに当てはまる場合を「終了」とみなします。
 * - プログラムカウンタがプログラムメモリの範囲を超えた
 * - プログラムカウンタが指す番地に命令が書き込まれていない（null）
 *
 * @param {object} cpuState CPU状態オブジェクト
 * @returns {boolean} 終了していれば true
 */
function isProgramFinished(cpuState) {
    const { programCounter, programMemory } = cpuState;
    if (programCounter >= programMemory.length) return true;
    if (programMemory[programCounter] === null) return true;
    return false;
}

/**
 * 命令を1つだけ実行します（フェッチ → デコード → 実行）。
 *
 * @param {object} cpuState CPU状態オブジェクト（この関数の中で書き換えられます）
 * @param {object} outputDeviceState 出力装置の状態オブジェクト（同様に書き換えられます）
 * @param {object} [inputDeviceState] 入力装置の状態オブジェクト（IN命令で使用。
 *   同様に書き換えられます。IN命令を使わないプログラムでは省略できます）
 * @returns {{finished: boolean, error: (string|null)}} 実行後にプログラムが終了したか、
 *   またエラー（入力値不足など）が起きた場合はそのメッセージ。
 *   errorがnullでない場合、プログラムカウンタは進めておらず、その命令はまだ
 *   実行されていない扱いになる（入力値を追加すれば同じ番地から再実行できる）。
 */
function step(cpuState, outputDeviceState, inputDeviceState) {
    if (isProgramFinished(cpuState)) {
        return { finished: true, error: null };
    }

    // フェッチ：現在のプログラムカウンタが指す命令を取り出す
    const { opcode, operand } = cpuState.programMemory[cpuState.programCounter];

    // デコード＋実行：命令の種類ごとに処理を分岐する
    switch (opcode) {
        case "LOAD_A":
            cpuState.registerA = cpuState.dataMemory[operand];
            break;

        case "LOAD_B":
            cpuState.registerB = cpuState.dataMemory[operand];
            break;

        case "STORE_A":
            cpuState.dataMemory[operand] = cpuState.registerA;
            break;

        case "STORE_B":
            cpuState.dataMemory[operand] = cpuState.registerB;
            break;

        case "ADD":
            cpuState.registerA = alu(cpuState.registerA, cpuState.registerB, "ADD");
            break;

        case "SUB":
            cpuState.registerA = alu(cpuState.registerA, cpuState.registerB, "SUB");
            break;

        case "OUT":
            outputDeviceState.outputValue = cpuState.dataMemory[operand];
            break;

        case "IN":
            // 入力値が1つも残っていない場合は、プログラムカウンタを進めずに
            // エラーを返して安全に停止する（この命令はまだ実行されていない扱い）
            if (!inputDeviceState || !hasNextInputValue(inputDeviceState)) {
                return {
                    finished: false,
                    error: "入力値が不足しています。実行前に入力値を設定してください。",
                };
            }
            cpuState.dataMemory[operand] = consumeInputValue(inputDeviceState);
            break;

        case "JUMP_Z":
            if (cpuState.registerA === 0) {
                cpuState.programCounter = operand;
                return { finished: false, error: null }; // PCを直接書き換えたので、下の+1は行わない
            }
            break;

        case "JUMP_GT_ZERO":
            if (cpuState.registerA > 0) {
                cpuState.programCounter = operand;
                return { finished: false, error: null };
            }
            break;

        default:
            throw new Error(`制御装置: 未対応の命令です: ${opcode}`);
    }

    // ジャンプしなかった場合は、次の番地へ進む
    cpuState.programCounter += 1;
    return { finished: false, error: null };
}

/**
 * プログラムが終了するまで命令を実行し続けます。
 *
 * 無限ループ対策として、実行したステップ数が maxSteps に達したら
 * 強制的に停止し、エラーメッセージを含む結果を返します。
 * IN命令で入力値が不足した場合も、同様にエラーを含む結果を返して停止します。
 *
 * @param {object} cpuState CPU状態オブジェクト（書き換えられます）
 * @param {object} outputDeviceState 出力装置の状態オブジェクト（書き換えられます）
 * @param {object} [inputDeviceState] 入力装置の状態オブジェクト（IN命令で使用。省略可）
 * @param {number} maxSteps 最大実行ステップ数（既定 DEFAULT_MAX_STEPS = 1000）
 * @returns {{finished: boolean, stepCount: number, error: string|null}} 実行結果
 */
function run(cpuState, outputDeviceState, inputDeviceState, maxSteps = DEFAULT_MAX_STEPS) {
    let stepCount = 0;

    while (!isProgramFinished(cpuState)) {
        const result = step(cpuState, outputDeviceState, inputDeviceState);

        if (result.error) {
            return {
                finished: false,
                stepCount,
                error: result.error,
            };
        }

        stepCount += 1;

        if (stepCount >= maxSteps) {
            return {
                finished: false,
                stepCount,
                error: "実行回数が上限に達しました。無限ループの可能性があります。",
            };
        }
    }

    return {
        finished: true,
        stepCount,
        error: null,
    };
}
