/**
 * input-device-state.js
 *
 * 入力装置の状態を管理するファイルです。
 * output-device-state.js と同じ考え方で、CPU内部の状態（cpu-state.js）とは
 * あえて別のオブジェクトにしています。元の模型計算機でも、CPUと入力装置は
 * 別々の装置だからです。
 *
 * IN命令は、あらかじめ設定しておいた値（values）を、設定した順番に
 * 1つずつ取り出して使います（キューのように先頭から消費する）。
 * 「リセット」操作では、設定した値そのもの（values）は残したまま、
 * どこまで使ったか（nextIndex）だけを最初に戻せるよう、値の保持と
 * 消費位置を分けて持つ。
 */

/**
 * 入力装置の状態オブジェクトを新しく作成します。
 *
 * - values    : あらかじめ設定した入力値の並び（数値の配列）
 * - nextIndex : 次にIN命令で取り出す値の位置（0始まり）
 *
 * @param {number[]} values 入力値の並び（省略時は空）
 * @returns {object} 初期化された入力装置の状態オブジェクト
 */
function createInputDeviceState(values) {
    return {
        values: Array.isArray(values) ? [...values] : [],
        nextIndex: 0,
    };
}

/**
 * 次に取り出せる入力値がまだ残っているかどうかを判定します。
 *
 * @param {object} inputDeviceState 入力装置の状態オブジェクト
 * @returns {boolean} 残っていれば true
 */
function hasNextInputValue(inputDeviceState) {
    return inputDeviceState.nextIndex < inputDeviceState.values.length;
}

/**
 * 次の入力値を1つ取り出し、消費位置（nextIndex）を1つ進めます。
 * 取り出せる値がない場合はnullを返し、nextIndexは進めません
 * （呼び出し側は、事前にhasNextInputValue()で確認しておくこと）。
 *
 * @param {object} inputDeviceState 入力装置の状態オブジェクト（書き換えられます）
 * @returns {number|null} 取り出した入力値（なければnull）
 */
function consumeInputValue(inputDeviceState) {
    if (!hasNextInputValue(inputDeviceState)) {
        return null;
    }
    const value = inputDeviceState.values[inputDeviceState.nextIndex];
    inputDeviceState.nextIndex += 1;
    return value;
}

/**
 * 消費位置（nextIndex）だけを最初（0）に戻します。
 * 設定した値そのもの（values）は変更しません
 * （「リセットしても入力値は残るが、使用位置は最初に戻る」という仕様のため）。
 *
 * @param {object} inputDeviceState 入力装置の状態オブジェクト（書き換えられます）
 */
function rewindInputDeviceState(inputDeviceState) {
    inputDeviceState.nextIndex = 0;
}
