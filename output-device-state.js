/**
 * output-device-state.js
 *
 * 出力装置の状態を管理するファイルです。
 * CPU内部の状態（cpu-state.js）とはあえて別のオブジェクトにしています。
 * 元の模型計算機でも、CPUと出力装置は別々の装置だからです。
 */

/**
 * 出力装置の状態オブジェクトを新しく作成します。
 *
 * - outputValue : OUT命令によって最後に出力された値
 *
 * 現段階では直近の出力値だけを保持します。
 * 将来、出力履歴（今までに出力した値の一覧）を表示したくなった場合は、
 * このオブジェクトに outputHistory: [] のような配列を追加するだけで
 * 拡張できるようにしてあります。
 *
 * @returns {object} 初期化された出力装置の状態オブジェクト
 */
function createOutputDeviceState() {
    return {
        outputValue: null,
        // 将来追加予定: outputHistory: []
    };
}
