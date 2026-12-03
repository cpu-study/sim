/**
 * alu.js
 *
 * 演算装置（ALU: Arithmetic Logic Unit）です。
 * 「計算するだけ」の役割に専念させ、レジスタの読み書きは行いません
 * （レジスタへの読み書きは制御装置の役目です）。
 *
 * 状態を持たない純粋な関数にしているので、
 * 例えば alu(3, 2, "ADD") は必ず 5 を返します。
 */

/**
 * ALUの計算を行います。
 *
 * @param {number} registerA Aレジスタの値
 * @param {number} registerB Bレジスタの値
 * @param {string} operation "ADD" または "SUB"
 * @returns {number} 計算結果
 */
function alu(registerA, registerB, operation) {
    switch (operation) {
        case "ADD":
            return registerA + registerB;
        case "SUB":
            return registerA - registerB;
        default:
            throw new Error(`ALU: 未対応の演算です: ${operation}`);
    }
}
