// Turns one stored mismatch into engineering evidence: what the reference expected,
// what the RTL did, which bits differ, how the instruction is encoded, and where to
// start looking. The starting points are rule-based (from the instruction and the
// pattern of differing bits). They are hints, not a root-cause analysis.
import { unitOf, UNITS } from './admin.js';

const HEX = /^0x[0-9a-f]+$/i;

const FORMATS = {
  0x33: 'R', 0x3b: 'R', 0x13: 'I', 0x1b: 'I', 0x03: 'I', 0x67: 'I', 0x73: 'I', 0x0f: 'I',
  0x23: 'S', 0x63: 'B', 0x37: 'U', 0x17: 'U', 0x6f: 'J',
};
const SEGMENTS = {
  R: [['funct7', 25, 31], ['rs2', 20, 24], ['rs1', 15, 19], ['funct3', 12, 14], ['rd', 7, 11], ['opcode', 0, 6]],
  I: [['imm[11:0]', 20, 31], ['rs1', 15, 19], ['funct3', 12, 14], ['rd', 7, 11], ['opcode', 0, 6]],
  S: [['imm[11:5]', 25, 31], ['rs2', 20, 24], ['rs1', 15, 19], ['funct3', 12, 14], ['imm[4:0]', 7, 11], ['opcode', 0, 6]],
  B: [['imm[12|10:5]', 25, 31], ['rs2', 20, 24], ['rs1', 15, 19], ['funct3', 12, 14], ['imm[4:1|11]', 7, 11], ['opcode', 0, 6]],
  U: [['imm[31:12]', 12, 31], ['rd', 7, 11], ['opcode', 0, 6]],
  J: [['imm[20|10:1|11|19:12]', 12, 31], ['rd', 7, 11], ['opcode', 0, 6]],
};

// Splits a 32-bit instruction word into its encoding fields.
export function decodeInstr(hex) {
  if (typeof hex !== 'string' || !HEX.test(hex.trim())) return null;
  const n = Number(BigInt(hex.trim()) & 0xffffffffn);
  const opcode = n & 0x7f;
  const fmt = FORMATS[opcode];
  if (!fmt || (n & 3) !== 3) return null;
  const fields = SEGMENTS[fmt].map(([name, lo, hi]) => {
    const width = hi - lo + 1;
    const value = Math.floor(n / 2 ** lo) % 2 ** width;
    return { name, lo, hi, width, value, bin: value.toString(2).padStart(width, '0') };
  });
  return { raw: n, fmt, opcode, rd: (n >>> 7) & 31, funct3: (n >>> 12) & 7, rs1: (n >>> 15) & 31, rs2: (n >>> 20) & 31, funct7: n >>> 25, fields };
}

// Which bits of two values differ (a hex string each).
export function bitDiff(rtl, iss) {
  if (typeof rtl !== 'string' || typeof iss !== 'string' || !HEX.test(rtl.trim()) || !HEX.test(iss.trim())) return null;
  const a = BigInt(rtl.trim());
  const b = BigInt(iss.trim());
  const digits = Math.max(rtl.trim().length, iss.trim().length) - 2;
  const width = digits > 8 ? 64 : 32;
  const x = a ^ b;
  const bits = [];
  for (let i = 0; i < width; i += 1) if ((x >> BigInt(i)) & 1n) bits.push(i);
  const pad = width / 4;
  const hex = (v) => `0x${v.toString(16).padStart(pad, '0')}`;
  let pattern = 'mixed';
  if (!bits.length) pattern = 'none';
  else if (b === 0n) pattern = 'ref-zero';
  else if (a === 0n) pattern = 'rtl-zero';
  else if (bits.length === 1 && bits[0] === width - 1) pattern = 'sign';
  else if (bits.length === 1) pattern = 'single';
  else if (bits.every((i) => i >= width / 2)) pattern = 'high-half';
  else if (bits.every((i) => i < 8)) pattern = 'low-byte';
  return { width, bits, count: bits.length, rtl: hex(a), iss: hex(b), xor: hex(x), pattern };
}

const PATTERN_TEXT = {
  none: 'The values are identical; the mismatch is in another field.',
  'ref-zero': 'The reference value is zero, but the RTL produced a non-zero value.',
  'rtl-zero': 'The RTL produced zero where the reference has a value.',
  single: 'A single bit differs.',
  sign: 'Only the sign bit differs.',
  'high-half': 'Only the upper half of the word differs.',
  'low-byte': 'Only the lowest byte differs.',
  mixed: 'Several bits differ across the word.',
};

const BRANCHES = /^(beq|bne|blt|bge|bltu|bgeu|jal|jalr)$/;
const LOADS = /^(lb|lh|lw|ld|lbu|lhu|lwu)$/;
const STORES = /^(sb|sh|sw|sd)$/;

function hintsFor({ type, mnemonic, dec, diff }) {
  const h = [];
  const m = mnemonic || '';
  if (/^mulh(su|u)?$/.test(m)) {
    h.push('Check the multiplier operand signedness. funct3 picks it: mulh is signed by signed, mulhsu is signed by unsigned, mulhu is unsigned by unsigned.');
    h.push('Check which half of the 64-bit product is written back. The high word is bits 63:32.');
    if (diff?.pattern === 'ref-zero') h.push('The reference high word is 0 for these operands. A non-zero RTL high word usually means an operand was sign-extended when it should not have been.');
  } else if (/^mul/.test(m)) {
    h.push('Check the low-word select (bits 31:0) of the product and the carry chain in the partial-product adder.');
  } else if (/^(div|divu|rem|remu)/.test(m)) {
    h.push('Check the special cases in the RISC-V M extension: division by zero returns all ones (remainder returns the dividend), and signed overflow returns the dividend.');
  } else if (LOADS.test(m) || (type === 'MEM' && !STORES.test(m))) {
    h.push('Check the load data alignment and the sign or zero extension for the access size (funct3 selects lb, lh, lw, lbu, lhu).');
  } else if (STORES.test(m) || type === 'MEM') {
    h.push('Check the byte enables and the data lane for the store size (funct3 selects sb, sh, sw) and the low address bits.');
  } else if (type === 'TRAP') {
    h.push('The trap behaviour differs. Check whether the decoder flags this encoding as illegal, and the exception path (cause, trap value, return address).');
    h.push('Check any CSR or privilege state this instruction should not touch.');
  } else if (BRANCHES.test(m)) {
    h.push('Check comparison signedness (blt and bge are signed, bltu and bgeu unsigned) and the branch target adder.');
  } else {
    h.push('Check the ALU operation select for this funct3 and funct7, and whether operand B is the register or the immediate.');
  }
  if (diff?.pattern === 'single') h.push('A single differing bit points to a stuck or flipped bit in the result mux or the register write path.');
  if (diff?.pattern === 'sign') h.push('Only bit 31 differs. Check sign extension, or arithmetic against logical right shift.');
  if (dec && dec.rd === 0) h.push('The destination is x0. Writes to x0 must be ignored.');
  return h;
}

// finding: {type, field, mnemonic}; occ: one stored occurrence.
export function diagnose(finding, occ) {
  if (!finding || !occ) return null;
  const type = finding.type || '';
  if (/^TEST(FAIL|ERROR)$/.test(type)) return null; // not a hardware mismatch: no unit, no bits
  const mnemonic = finding.mnemonic || '';
  const dec = decodeInstr(occ.instr);
  const diff = bitDiff(occ.rtl_value, occ.iss_value);
  const unit = unitOf({ mnemonic, type });
  const writes = type === 'REGMISMATCH' && dec;
  const target = writes ? `x${dec.rd}` : type === 'MEM' ? 'memory' : type === 'TRAP' ? 'the trap state' : (finding.field || 'the result');
  const where = occ.pc ? ` at pc ${occ.pc}` : '';
  const asm = occ.disasm ? occ.disasm : mnemonic;
  const summary = diff
    ? `${asm}${where}: ${target} should be ${diff.iss} (reference). The RTL gave ${diff.rtl}.`
    : (occ.description || `${mnemonic} differs from the reference${where}.`);
  return {
    unit, unitLabel: UNITS.find((u) => u.id === unit)?.label || unit, target, summary, dec, diff,
    pattern: diff ? PATTERN_TEXT[diff.pattern] : null,
    hints: hintsFor({ type, mnemonic, dec, diff }),
  };
}

// Text strip of the differing bits, most significant first, grouped by byte.
// A filled square is a differing bit, an empty one is equal.
export function bitStrip(diff) {
  if (!diff) return '';
  const set = new Set(diff.bits);
  const groups = [];
  for (let hi = diff.width - 1; hi >= 0; hi -= 8) {
    let g = '';
    for (let i = hi; i > hi - 8; i -= 1) g += set.has(i) ? '\u25A0' : '\u25A1';
    groups.push(g);
  }
  return groups.join(' ');
}
